/**
 * Pre-launch mode (PRELAUNCH=1): the site shows a single "coming soon" page. No wallet, no chain reads, no test data.
 * The repo link shows only once REPO_PUBLIC=1 (the repository is private until then).
 */
export const PRELAUNCH = process.env.PRELAUNCH === "1";
/** Preview mode (PREVIEW=1): every page open with labelled example launches; no wallet, nothing can be signed. */
export const PREVIEW = process.env.PREVIEW === "1" && !PRELAUNCH;
/** A public Ethereum RPC for read-only mainnet reads in preview (the Treasury Safe). Overridable. */
export const MAINNET_PUBLIC_RPCS = (process.env.MAINNET_PUBLIC_RPC ?? "https://ethereum-rpc.publicnode.com,https://eth-mainnet.public.blastapi.io").split(",");
export const REPO_PUBLIC = process.env.REPO_PUBLIC === "1";
export const REPO_URL = "https://github.com/Tacforge/tacforge";
export const TREASURY_SAFE = "0xA18526e8816f201d29934cBAaAF6731EfFD0668E";
export const SITE_URL = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : "http://localhost:3000";
export const TAGLINE = "Fair launches on Tacit. Launches coming soon.";
