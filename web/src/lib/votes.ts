import { type Address, encodeAbiParameters, type Hex, isHex, keccak256, toHex } from "viem";

/** Matches the Vote enum in DisputeCourt.sol. */
export const VOTE = { client: 1, freelancer: 2 } as const;
export type VoteChoice = keyof typeof VOTE;
export type SavedVote = { choice: VoteChoice; salt: Hex };

export const createSalt = (): Hex => toHex(crypto.getRandomValues(new Uint8Array(32)));

/** Same formula as DisputeCourt.hashVote. Computed here because an RPC provider would otherwise see the vote. */
export function voteCommitment(disputeId: bigint, juror: Address, { choice, salt }: SavedVote): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "uint256" }, { type: "address" }, { type: "uint8" }, { type: "bytes32" }],
      [disputeId, juror, VOTE[choice], salt],
    ),
  );
}

/** One line a juror can keep as a backup: `client:0x…`. */
export const encodeVote = ({ choice, salt }: SavedVote) => `${choice}:${salt}`;

export function decodeVote(code: string): SavedVote | null {
  const [choice, salt] = code.trim().split(":");
  if ((choice === "client" || choice === "freelancer") && isHex(salt) && salt.length === 66) {
    return { choice, salt };
  }
  return null;
}

const storageKey = (court: Address, disputeId: string | number, juror: Address) =>
  `trustlance.vote.${court}.${disputeId}.${juror}`.toLowerCase();

export function saveVote(court: Address, disputeId: string | number, juror: Address, vote: SavedVote) {
  try {
    localStorage.setItem(storageKey(court, disputeId, juror), encodeVote(vote));
  } catch {
    // Storage can be full or blocked; the juror still sees the code on screen.
  }
}

export function loadVote(court: Address, disputeId: string | number, juror: Address): SavedVote | null {
  try {
    return decodeVote(localStorage.getItem(storageKey(court, disputeId, juror)) ?? "");
  } catch {
    return null;
  }
}
