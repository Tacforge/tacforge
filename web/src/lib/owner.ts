import type { Address } from "viem";

/** What the Treasury's owner is, read live. Only a contract with a threshold of 2 or more counts as a real multisig. */
export type OwnerInfo =
  | { kind: "safe"; address: Address; threshold: number; owners: Address[]; version: string | null; ok: boolean }
  | { kind: "eoa"; address: Address; ok: false }
  | { kind: "contract"; address: Address; ok: false };

export function classifyOwner(o: { address: Address; hasCode: boolean; threshold: bigint | null; owners: Address[] | null; version: string | null }): OwnerInfo {
  if (!o.hasCode) return { kind: "eoa", address: o.address, ok: false };
  if (o.threshold === null || o.owners === null) return { kind: "contract", address: o.address, ok: false };
  const threshold = Number(o.threshold);
  return { kind: "safe", address: o.address, threshold, owners: o.owners, version: o.version, ok: threshold >= 2 && o.owners.length >= threshold };
}

export function ownerLine(o: OwnerInfo): string {
  if (o.kind === "safe") return `Safe multisig, ${o.threshold} of ${o.owners.length} signers`;
  if (o.kind === "eoa") return "a single key, not a multisig";
  return "a contract that isn't a recognisable multisig";
}

export function ownerWarning(o: OwnerInfo): string | null {
  if (o.ok) return null;
  if (o.kind === "eoa") return "The Treasury is controlled by a single key, not a multisig. One person could move every fee.";
  if (o.kind === "contract") return "The Treasury's owner is a contract that doesn't report signers and a threshold, so it can't be checked as a multisig.";
  return `The Treasury's multisig needs only ${o.threshold} of ${o.owners.length} signers. It should need at least 2.`;
}
