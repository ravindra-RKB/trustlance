"use client";

import {
  disputeCourtAbi,
  escrowAbi,
  escrowFactoryAbi,
  reputationAbi,
  testTokenAbi,
} from "@trustlance/contracts/abi";
import { type Address, erc20Abi, zeroAddress } from "viem";
import { useAccount, useBlock, useReadContract, useReadContracts } from "wagmi";
import { useAppConfig } from "@/components/config-provider";
import { formatAmount, sameAddress } from "./format";

export type Token = { address: Address | null; symbol: string; decimals: number };

const ETH: Token = { address: null, symbol: "ETH", decimals: 18 };

export const money = (value: bigint | string, token: Token) =>
  `${formatAmount(BigInt(value), token.decimals)} ${token.symbol}`;

/** Symbols and decimals. Only tokens outside our own deployment need a network request. */
export function useTokens(addresses: (string | null | undefined)[]) {
  const { contracts } = useAppConfig();
  const unknown = [...new Set(addresses)].filter(
    (address): address is Address => Boolean(address) && !sameAddress(address, contracts.stablecoin),
  );
  const { data } = useReadContracts({
    allowFailure: false,
    contracts: unknown.flatMap(
      (address) =>
        [
          { address, abi: erc20Abi, functionName: "symbol" },
          { address, abi: erc20Abi, functionName: "decimals" },
        ] as const,
    ),
    query: { enabled: unknown.length > 0, staleTime: Infinity },
  });
  function tokenOf(address: string | null | undefined): Token {
    if (!address) return ETH;
    if (sameAddress(address, contracts.stablecoin)) {
      return { address: contracts.stablecoin, symbol: "mUSD", decimals: 6 };
    }
    const index = unknown.findIndex((item) => sameAddress(item, address));
    return {
      address: address as Address,
      symbol: String(data?.[index * 2] ?? "tokens"),
      decimals: Number(data?.[index * 2 + 1] ?? 18),
    };
  }
  /** Files with exact amounts must not be written before the decimals are known. */
  return { tokenOf, ready: unknown.length === 0 || Boolean(data) };
}

export const useToken = (address: string | null | undefined): Token => useTokens([address]).tokenOf(address);

/**
 * Time of the latest block. Contracts compare deadlines with this clock, not with the one on this computer,
 * so the page only offers an action when the contract will accept it.
 */
export function useChainTime(): number | null {
  const { data } = useBlock({ watch: true });
  return data ? Number(data.timestamp) : null;
}

const POLL = { refetchInterval: 5_000 } as const;

/** Live contract state of one job. Buttons depend on this and not on the indexer, which can lag behind. */
export function useEscrow(escrow: Address) {
  const { address: me } = useAccount();
  const contract = { address: escrow, abi: escrowAbi } as const;
  const { data } = useReadContracts({
    allowFailure: false,
    contracts: [
      { ...contract, functionName: "getJob" },
      { ...contract, functionName: "getMilestones" },
      { ...contract, functionName: "getSettlement" },
      { ...contract, functionName: "credits", args: [me ?? zeroAddress] },
      { ...contract, functionName: "hasApplied", args: [me ?? zeroAddress] },
    ],
    query: POLL,
  });
  if (!data) return null;
  const [job, milestones, [offer, offerValid], credit, hasApplied] = data;
  return { job, milestones, offer: offerValid ? offer : null, credit, hasApplied: me ? hasApplied : false };
}

export type EscrowState = NonNullable<ReturnType<typeof useEscrow>>;

/** Fixed parameters of the court, read from the contract so the texts always match the deployment. */
export function useCourtTerms() {
  const { contracts } = useAppConfig();
  const court = { address: contracts.court, abi: disputeCourtAbi } as const;
  const { data } = useReadContracts({
    allowFailure: false,
    contracts: [
      { ...court, functionName: "arbitrationFee" },
      { ...court, functionName: "stakePerCase" },
      { ...court, functionName: "commitPeriod" },
      { ...court, functionName: "revealPeriod" },
      { ...court, functionName: "drawTimeout" },
    ],
    query: { staleTime: Infinity },
  });
  if (!data) return null;
  const [arbitrationFee, stakePerCase, commitPeriod, revealPeriod, drawTimeout] = data;
  return {
    arbitrationFee,
    stakePerCase,
    commitPeriod: Number(commitPeriod),
    revealPeriod: Number(revealPeriod),
    drawTimeout: Number(drawTimeout),
  };
}

export function useFactoryTerms() {
  const { contracts } = useAppConfig();
  const factory = { address: contracts.factory, abi: escrowFactoryAbi } as const;
  const { data } = useReadContracts({
    allowFailure: false,
    contracts: [
      { ...factory, functionName: "feeBps" },
      { ...factory, functionName: "paused" },
    ],
    query: { refetchInterval: 30_000 },
  });
  return data ? { feeBps: data[0], paused: data[1] } : null;
}

/** Balance, and how much `spender` may already take. */
export function useTokenAccount(token: Address, spender: Address) {
  const { address: me } = useAccount();
  const contract = { address: token, abi: testTokenAbi } as const;
  const { data } = useReadContracts({
    allowFailure: false,
    contracts: [
      { ...contract, functionName: "balanceOf", args: [me ?? zeroAddress] },
      { ...contract, functionName: "allowance", args: [me ?? zeroAddress, spender] },
      { ...contract, functionName: "faucetAmount" },
    ],
    query: { enabled: Boolean(me), ...POLL },
  });
  return data ? { balance: data[0], allowance: data[1], faucetAmount: data[2] } : null;
}

export function useJuror() {
  const { contracts } = useAppConfig();
  const { address: me } = useAccount();
  const court = { address: contracts.court, abi: disputeCourtAbi } as const;
  const { data } = useReadContracts({
    allowFailure: false,
    contracts: [
      { ...court, functionName: "getJuror", args: [me ?? zeroAddress] },
      { ...court, functionName: "ethCredits", args: [me ?? zeroAddress] },
      { ...court, functionName: "poolSize" },
      { ...court, functionName: "pendingDraws" },
    ],
    query: POLL,
  });
  if (!data) return null;
  return { ...data[0], ethCredit: data[1], poolSize: Number(data[2]), pendingDraws: Number(data[3]) };
}

/** Money waiting for the connected account, per escrow. */
export function useCredits(escrows: Address[]) {
  const { address: me } = useAccount();
  const { data } = useReadContracts({
    allowFailure: false,
    contracts: escrows.map(
      (address) => ({ address, abi: escrowAbi, functionName: "credits", args: [me ?? zeroAddress] }) as const,
    ),
    query: { enabled: Boolean(me) && escrows.length > 0, ...POLL },
  });
  return new Map(escrows.map((address, index) => [address, data?.[index] ?? 0n]));
}

/** Which side already rated a completed job. */
export function useCompletedJob(escrow: Address) {
  const { contracts } = useAppConfig();
  const { data } = useReadContract({
    address: contracts.reputation,
    abi: reputationAbi,
    functionName: "getCompletedJob",
    args: [escrow],
    query: POLL,
  });
  return data;
}
