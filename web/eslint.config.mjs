import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Tests and the local dev-chain script may use `any` for viem test fixtures; app code may not.
  { files: ["tests/**", "e2e/**", "scripts/**"], rules: { "@typescript-eslint/no-explicit-any": "off" } },
  // Vendored Tacit library: kept byte-for-byte as published, so it isn't linted.
  globalIgnores(["src/vendor/**"]),
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-preview/**", ".next-sepolia/**", ".next-bundle-check/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
