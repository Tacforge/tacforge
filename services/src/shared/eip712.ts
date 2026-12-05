import type { Address } from "viem";

/** EIP-712 types, identical to the contracts' typehashes (TacForgeMint.sol:68-71, TacForgeFactory.sol:37-43). */
export const mintAuthTypes = {
  MintAuth: [
    { name: "payer", type: "address" },
    { name: "to", type: "address" },
    { name: "maxRelayerFee", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const refundAuthTypes = {
  RefundAuth: [
    { name: "holder", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "maxRelayerFee", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const launchAuthTypes = {
  LaunchAuth: [
    { name: "creator", type: "address" },
    { name: "params", type: "LaunchParams" },
    { name: "maxRelayerFee", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
  LaunchParams: [
    { name: "name", type: "string" },
    { name: "symbol", type: "string" },
    { name: "metadataURI", type: "string" },
  ],
} as const;

export const mintDomain = (chainId: number, launch: Address) =>
  ({ name: "TacForgeMint", version: "1", chainId, verifyingContract: launch }) as const;
export const factoryDomain = (chainId: number, factory: Address) =>
  ({ name: "TacForgeFactory", version: "1", chainId, verifyingContract: factory }) as const;
