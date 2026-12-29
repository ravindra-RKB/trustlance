/**
 * Demo wallets for the local chain. Anvil unlocks its ten well-known accounts, so these wallets only forward
 * requests to the local node; there is no private key in this code. They announce themselves through EIP-6963
 * exactly like a browser extension, so the app treats them like any other wallet.
 */
import { numberToHex, type Address, type EIP1193RequestFn, type Hex } from "viem";

const DEMO_ACCOUNTS: { id: string; name: string; address: Address; color: string }[] = [
  {
    id: "client",
    name: "Demo: Client",
    address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    color: "#4a2fd0",
  },
  {
    id: "freelancer",
    name: "Demo: Freelancer",
    address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
    color: "#1b1430",
  },
  {
    id: "juror-1",
    name: "Demo: Juror 1",
    address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
    color: "#9a5b00",
  },
  {
    id: "juror-2",
    name: "Demo: Juror 2",
    address: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
    color: "#9a5b00",
  },
  {
    id: "juror-3",
    name: "Demo: Juror 3",
    address: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
    color: "#9a5b00",
  },
  {
    id: "juror-4",
    name: "Demo: Juror 4",
    address: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
    color: "#9a5b00",
  },
  {
    id: "juror-5",
    name: "Demo: Juror 5",
    address: "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955",
    color: "#9a5b00",
  },
];

type Listener = (...args: unknown[]) => void;

/** Remembers which demo wallets were allowed to connect, as a browser extension would after a reload. */
const permission = (address: Address) => {
  const key = `trustlance.demo-wallet.${address.toLowerCase()}`;
  return {
    granted: () => localStorage.getItem(key) === "allowed",
    grant: () => localStorage.setItem(key, "allowed"),
    revoke: () => localStorage.removeItem(key),
  };
};

class DemoProvider {
  private listeners = new Map<string, Set<Listener>>();

  constructor(
    private readonly address: Address,
    private readonly rpcUrl: string,
    private readonly chainId: number,
  ) {}

  on(event: string, listener: Listener) {
    const set = this.listeners.get(event) ?? new Set();
    this.listeners.set(event, set.add(listener));
    return this;
  }

  removeListener(event: string, listener: Listener) {
    this.listeners.get(event)?.delete(listener);
    return this;
  }

  request = (async ({ method, params }: { method: string; params?: unknown }) => {
    const access = permission(this.address);
    switch (method) {
      case "eth_requestAccounts":
        access.grant();
        return [this.address];
      case "eth_accounts":
        return access.granted() ? [this.address] : [];
      case "eth_chainId":
        // A wallet knows its own network. Asking the node would disconnect the user after a reload when that one
        // request gets lost.
        return numberToHex(this.chainId);
      case "wallet_requestPermissions":
        access.grant();
        return [
          {
            parentCapability: "eth_accounts",
            caveats: [{ type: "restrictReturnedAccounts", value: [this.address] }],
          },
        ];
      case "wallet_revokePermissions":
        access.revoke();
        return null;
      case "wallet_switchEthereumChain":
      case "wallet_addEthereumChain":
        return null;
      default:
        return this.forward(method, params);
    }
  }) as EIP1193RequestFn;

  private async forward(method: string, params: unknown) {
    const response = await fetch(this.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: params ?? [] }),
    });
    const { result, error } = (await response.json()) as {
      result?: unknown;
      error?: { code: number; message: string; data?: Hex };
    };
    if (error) throw Object.assign(new Error(error.message), { code: error.code, data: error.data });
    return result;
  }
}

const icon = (color: string, label: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${color}"/><text x="16" y="22" font-family="sans-serif" font-size="17" font-weight="700" fill="#c6f135" text-anchor="middle">${label}</text></svg>`,
  )}`;

let announced = false;

export function announceDemoWallets(rpcUrl: string, chainId: number) {
  if (announced || typeof window === "undefined") return;
  announced = true;
  const details = DEMO_ACCOUNTS.map(({ id, name, address, color }) =>
    Object.freeze({
      info: Object.freeze({
        uuid: `7f1d0a52-0000-4000-8000-${address.slice(2, 14).toLowerCase()}`,
        name,
        rdns: `local.trustlance.${id}`,
        icon: icon(color, id.startsWith("juror") ? id.slice(-1) : name.charAt(6)),
      }),
      provider: new DemoProvider(address, rpcUrl, chainId),
    }),
  );
  const announce = () => {
    for (const detail of details) {
      window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
    }
  };
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
}

/** Role label for a demo account, so people can tell the addresses apart on the local chain. */
export function demoLabel(address: string): string | null {
  const account = DEMO_ACCOUNTS.find((item) => item.address.toLowerCase() === address.toLowerCase());
  return account ? account.name.replace("Demo: ", "") : null;
}
