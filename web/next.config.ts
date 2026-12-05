import type { NextConfig } from "next";

/**
 * Security headers. The site asks wallets to sign, so it must never be framed (clickjacking). A full script CSP needs
 * per-request nonces for Next's inline scripts; that is left for hosting setup (docs/LAUNCH-CHECKLIST.md).
 */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

/**
 * Sepolia's addresses are only in a Sepolia build. Every other build (mainnet, preview, local) resolves
 * "tacforge-sepolia-addresses" to an empty stub, so no Sepolia address is in its bundles (tests/mainnet-bundle.test.ts).
 */
const SEPOLIA_BUILD = process.env.NEXT_PUBLIC_TACFORGE_CHAIN_ID === "11155111";
const sepoliaAddresses = SEPOLIA_BUILD ? "./src/lib/tacit-sepolia.ts" : "./src/lib/tacit-sepolia.stub.ts";

const nextConfig: NextConfig = {
  turbopack: { resolveAlias: { "tacforge-sepolia-addresses": sepoliaAddresses } },
  // The preview build (PREVIEW=1) goes to its own folder locally, so it and the normal build can run side by side.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // The link-preview image and icons read these TTF fonts at request time; make sure they ship with the server code.
  outputFileTracingIncludes: { "/*": ["./src/fonts/og-*.ttf"] },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
