/**
 * Whether the site is showing live Ethereum mainnet. Anything else (a local fork, a misconfigured RPC, a missing
 * factory) is test data and gets the LOCAL TEST DATA banner. Pure, so every case is unit-tested.
 */
export function isLiveMainnet(o: { network: string; configuredChainId: number; rpcChainId: number | null; factory: string | null }) {
  return o.network === "mainnet" && o.configuredChainId === 1 && o.rpcChainId === 1 && o.factory !== null;
}
