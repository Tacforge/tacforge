// Minimal types for the vendored Tacit library (only what TacForge uses).
export type ExitCall = { target: string; value: bigint | string; token: string; amount: bigint | string; push: boolean; data: string };
export type ExitRecipe = { exitedAsset: string; feeAsset: string; finalRecipient: string; deadline: bigint | string; nonce: bigint | string; calls: ExitCall[]; sweepTokens: string[]; minOuts: (bigint | string)[] };
export function makeConfidentialRouter(o: { secp: unknown; keccak256: (b: Uint8Array) => Uint8Array; sha256: (b: Uint8Array) => Uint8Array; cfg: { chainId: number | bigint; router: string } }): {
  encodeExitRecipe(r: ExitRecipe): string;
  exitRecipeSalt(r: ExitRecipe): string;
  escrowAddressForCalldata(r: ExitRecipe): string;
  activateExitCalldata(r: ExitRecipe): string;
};
