/**
 * Preview mode (PREVIEW=1): the whole site is open, but nothing is deployed and nothing can be signed. The three
 * example launches are fixtures (src/lib/fixtures.ts), labelled everywhere they appear. Client-safe constants only;
 * the flag itself is read on the server (src/lib/prelaunch.ts) and passed to client components in ClientConfig.
 */
export const EXAMPLE_LABEL = "Example: preview data, not a real token";
export const PREVIEW_BANNER = "Preview: minting isn't open yet. Contracts aren't deployed.";
export const OPENS_AT_LAUNCH = "Opens at launch";
