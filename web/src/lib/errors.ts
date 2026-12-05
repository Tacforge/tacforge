/**
 * Plain-language messages for contract reverts. Tacit's pool reports our token's pool-deposit lock (G10) as Solady's
 * generic `TransferFromFailed()`, so in a pool context that error is translated to the lock it really is.
 */
export type ErrorContext = "pool" | "mint" | "refund" | "swap" | "create" | "transfer";

const TRANSFER_FROM_FAILED = "0x7939f424";
export const POOL_LOCKED = "This token can't enter Tacit's pool until it graduates.";

const MESSAGES: Record<string, string> = {
  TokensLockedUntilGraduation: "Tokens unlock at graduation. Until then they can only be minted, or returned for a refund.",
  PrivateTransfersLockedUntilGraduation: POOL_LOCKED,
  MintClosed: "Minting has closed for this launch.",
  AlreadyGraduated: "This launch has already graduated.",
  PoolRetired: "Tacit has retired its pool, so this launch can't mint. Refunds are open.",
  OneMintPerTransaction: "Only one mint per launch per transaction.",
  RefundsNotOpen: "Refunds aren't open. They open if the launch misses its deadline.",
  NotFailed: "This launch hasn't failed, so there's nothing to refund.",
  RefundsOpen: "Refunds are open, so minting has stopped.",
  BadRecipient: "That recipient address can't receive tokens.",
  ZeroAmount: "Enter an amount above zero.",
  LaunchCapReached: "The 25-launch beta limit has been reached.",
  BadName: "That name is reserved or invalid.",
  BadSymbol: "That ticker is reserved or invalid.",
  BadPrice: "The price must be between 1 and 10 TAC, in steps of 0.01.",
  BadURI: "The image link is too long.",
  Expired: "The signature expired. Sign again.",
  NonceUsed: "That signature was already used or cancelled.",
  FeeTooHigh: "The relayer fee is higher than you allowed.",
  BadSignature: "The signature doesn't match.",
  InsufficientBalance: "Not enough balance.",
  InsufficientAllowance: "Not approved for that amount.",
  SlippageExceeded: "The price moved more than your slippage limit.",
};

/** Find the revert name or selector anywhere in a viem error chain. */
type ErrLike = { data?: unknown; errorName?: unknown; signature?: unknown; cause?: unknown; message?: unknown; shortMessage?: unknown };
const asErr = (v: unknown): ErrLike | null => (v && typeof v === "object" ? (v as ErrLike) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export function revertName(err: unknown): string | null {
  let e = asErr(err);
  for (let i = 0; e && i < 10; i++) {
    const name = str(asErr(e.data)?.errorName) ?? str(e.errorName);
    if (name) return name;
    const data = str(e.data);
    const sig = str(e.signature) ?? (data && data.length >= 10 ? data.slice(0, 10) : null);
    if (sig) return sig;
    e = asErr(e.cause);
  }
  const m = String(asErr(err)?.message ?? err).match(/0x[0-9a-f]{8}\b/i);
  return m ? m[0].toLowerCase() : null;
}

export function translateError(err: unknown, ctx: ErrorContext): string {
  const msg = String(asErr(err)?.shortMessage ?? asErr(err)?.message ?? err);
  if (/user rejected|denied|rejected the request/i.test(msg)) return "You cancelled in your wallet.";
  const name = revertName(err);
  if (name === "TransferFromFailed" || name === TRANSFER_FROM_FAILED) {
    if (ctx === "pool") return POOL_LOCKED;
    if (ctx === "refund") return "The tokens couldn't be returned. Check that you approved the refund.";
    return "Not enough TAC, or TAC isn't approved for this.";
  }
  if (name && MESSAGES[name]) return MESSAGES[name]!;
  if (/insufficient funds/i.test(msg)) return "Not enough ETH for gas.";
  return "The transaction would fail. Nothing was sent.";
}
