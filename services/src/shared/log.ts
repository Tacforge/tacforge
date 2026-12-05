/** Minimal JSON logger. Anything that looks like a 32-byte secret is redacted before printing. */
const SECRET = /0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/g;
const SECRET_KEYS = /key|secret|mnemonic|password|token_?auth/i;

/** Values under keys named like secrets are dropped; 32-byte hex strings anywhere else are kept only if the caller marks
 *  them public (hashes and ids) by putting them under a key ending in "Hash", "Id" or "Digest". */
function scrub(value: unknown, key = ""): unknown {
  if (SECRET_KEYS.test(key)) return "[redacted]";
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string") return /(Hash|Id|Digest|hash|id|digest)$/.test(key) ? value : value.replace(SECRET, "[redacted-32B]");
  if (Array.isArray(value)) return value.map((v) => scrub(v));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, k)]));
  }
  return value;
}

export type Level = "debug" | "info" | "warn" | "error";
export function log(level: Level, msg: string, fields: Record<string, unknown> = {}) {
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...(scrub(fields) as object) });
  (level === "error" || level === "warn" ? console.error : console.log)(line);
}
export const _scrubForTest = scrub;
