import { BaseError, ContractFunctionRevertedError, encodeErrorResult, parseAbi } from "viem";
import { describe, expect, it } from "vitest";
import { POOL_LOCKED, revertName, translateError } from "@/lib/errors";

const solady = parseAbi(["error TransferFromFailed()"]);
const ours = parseAbi(["error MintClosed()", "error TokensLockedUntilGraduation()"]);
const revert = (abi: any, name: string) =>
  new ContractFunctionRevertedError({ abi, data: encodeErrorResult({ abi, errorName: name }), functionName: "x" });

describe("error translation", () => {
  it("turns Tacit's generic TransferFromFailed into the pool lock message in a pool context", () => {
    expect(translateError(revert(solady, "TransferFromFailed"), "pool")).toBe(POOL_LOCKED);
    expect(POOL_LOCKED).toBe("This token can't enter Tacit's pool until it graduates.");
  });

  it("recognises the bare selector too", () => {
    const e = new BaseError("reverted", { cause: { data: "0x7939f424" } as any });
    expect(revertName(e)).toBe("0x7939f424");
    expect(translateError(e, "pool")).toBe(POOL_LOCKED);
  });

  it("explains TransferFromFailed differently when minting", () => {
    expect(translateError(revert(solady, "TransferFromFailed"), "mint")).toMatch(/Not enough TAC/);
  });

  it("names our own errors in plain language", () => {
    expect(translateError(revert(ours, "MintClosed"), "mint")).toBe("Minting has closed for this launch.");
    expect(translateError(revert(ours, "TokensLockedUntilGraduation"), "transfer")).toMatch(/unlock at graduation/);
  });

  it("handles a wallet rejection and unknown errors", () => {
    expect(translateError(new Error("User rejected the request."), "mint")).toBe("You cancelled in your wallet.");
    expect(translateError(new Error("boom"), "mint")).toBe("The transaction would fail. Nothing was sent.");
  });
});
