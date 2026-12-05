/**
 * Lookalike checks for launch names and tickers, run before the creator signs. The contract itself only rejects the
 * reserved names (case-insensitive): "Tacit Token", anything containing "TacForge" or "Official", and the ticker "TAC".
 * This catches the tricks the contract can't: other alphabets, invisible characters and digit-for-letter spellings.
 */

/** Letters from other alphabets that look like Latin ones, plus digit and symbol stand-ins. */
const CONFUSABLE: Record<string, string> = {
  // Cyrillic
  "а": "a", "в": "b", "е": "e", "ё": "e", "к": "k", "м": "m", "н": "h", "о": "o", "р": "p", "с": "c", "т": "t", "у": "y", "х": "x",
  "і": "i", "ї": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ԛ": "q", "ԝ": "w", "һ": "h", "ӏ": "i",
  // Greek
  "α": "a", "β": "b", "ε": "e", "η": "n", "ι": "i", "κ": "k", "μ": "u", "ν": "v", "ο": "o", "ρ": "p", "τ": "t", "υ": "u", "χ": "x", "ω": "w",
  // Latin lookalikes
  "ı": "i", "ɩ": "i", "ɡ": "g", "ʟ": "i", "ℓ": "i",
  // digits and symbols
  "0": "o", "1": "i", "l": "i", "|": "i", "!": "i", "3": "e", "4": "a", "@": "a", "5": "s", "$": "s", "7": "t", "+": "t", "8": "b", "9": "g",
};
const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁯ㅤ︀-️﻿]/u;

export function skeleton(s: string): string {
  return [...s.normalize("NFKC").toLowerCase()]
    .map((ch) => CONFUSABLE[ch] ?? ch)
    .join("")
    .replace(/[^a-z]/g, "");
}

export type NameReport = { blocked: string[]; warnings: string[] };

/** Shown when the factory contract itself will revert (BadName / BadSymbol). */
export const RESERVED = "Reserved: the contract will reject this";

/**
 * Exact mirrors of TacForgeFactory.isReservedName / isReservedSymbol: lowercase A–Z only (byte-wise, like `_lower`),
 * then compare. JavaScript's toLowerCase also folds some non-ASCII letters, which the contract doesn't, so it isn't used.
 * Parity with the deployed contract is tested in tests/fork.test.ts.
 */
const asciiLower = (s: string) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
export const isReservedName = (name: string) => {
  const n = asciiLower(name);
  return n === "tacit token" || n.includes("tacforge") || n.includes("official");
};
export const isReservedSymbol = (symbol: string) => asciiLower(symbol) === "tac";

export function checkName(name: string): NameReport {
  const blocked: string[] = [];
  const warnings: string[] = [];
  if (isReservedName(name)) {
    const n = asciiLower(name);
    blocked.push(n === "tacit token" ? '"Tacit Token" is the name Tacit uses for its own tokens.' : n.includes("tacforge") ? 'Names containing "TacForge" are reserved.' : 'Names containing "Official" are reserved.');
  }
  warnings.push(...shared(name));
  const sk = skeleton(name);
  if (!blocked.length) {
    if (sk.includes("tacit")) warnings.push('This name reads as "Tacit". It could make people think the token is made by Tacit.');
    if (sk.includes("tacforge") || sk.includes("tacforg")) warnings.push('This name reads as "TacForge". It could make people think we made it.');
    if (sk.includes("officiai") || sk.includes("official")) warnings.push('This name reads as "Official".');
  }
  return { blocked, warnings: [...new Set(warnings)] };
}

export function checkSymbol(symbol: string): NameReport {
  const blocked: string[] = [];
  const warnings: string[] = [];
  if (isReservedSymbol(symbol)) blocked.push('The ticker "TAC" belongs to Tacit\'s token.');
  warnings.push(...shared(symbol));
  const sk = skeleton(symbol);
  if (!blocked.length && (sk === "tac" || sk.includes("tacit"))) warnings.push('This ticker reads as "TAC". It could be mistaken for Tacit\'s token.');
  return { blocked, warnings: [...new Set(warnings)] };
}

function shared(s: string): string[] {
  const w: string[] = [];
  if (INVISIBLE.test(s)) w.push("Contains invisible characters.");
  if (/\p{Script=Cyrillic}/u.test(s)) w.push("Contains Cyrillic letters, which can look identical to Latin ones.");
  if (/\p{Script=Greek}/u.test(s)) w.push("Contains Greek letters, which can look identical to Latin ones.");
  else if (/[^\x20-\x7E]/u.test(s) && !/\p{Script=Cyrillic}/u.test(s)) w.push("Contains characters outside plain A–Z, 0–9 and punctuation.");
  if (s !== s.trim() || /\s{2,}/.test(s)) w.push("Has extra spaces.");
  return w;
}
