import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Suspense } from "react";
import "./globals.css";
import "./site.css";
import { Footer, Header, NetworkBanner, NetworkBannerFallback } from "@/components/Frame";
import { FooterOwner } from "@/components/OwnerProof";
import { WalletProvider } from "@/components/Wallet";
import { siteConfig, type ClientConfig } from "@/lib/config";
import { head } from "@/lib/data";
import { PRELAUNCH, PREVIEW, SITE_URL, TAGLINE } from "@/lib/prelaunch";
import { PREVIEW_BANNER } from "@/lib/preview";
import { PrelaunchFrame } from "@/components/Prelaunch";

const sans = localFont({
  src: [{ path: "../fonts/schibsted-grotesk-latin.woff2", weight: "400 600", style: "normal" }],
  variable: "--font-sans",
  display: "swap",
});
/** Bricolage Grotesque Semibold (OFL) for headings. */
const display = localFont({
  src: [{ path: "../fonts/bricolage-grotesque-600.woff2", weight: "600", style: "normal" }],
  variable: "--font-display",
  display: "swap",
});
/** Instrument Serif Italic (OFL), only for the second line of the homepage headline. */
const serif = localFont({
  src: [{ path: "../fonts/instrument-serif-400-italic-latin.woff2", weight: "400", style: "italic" }],
  variable: "--font-serif",
  display: "swap",
});
const mono = localFont({
  src: [
    { path: "../fonts/ibm-plex-mono-400-latin.woff2", weight: "400", style: "normal" },
    { path: "../fonts/ibm-plex-mono-500-latin.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-mono",
  display: "swap",
});

const DESCRIPTION = PRELAUNCH
  ? `${TAGLINE} 21,000,000 supply, 1,050 mints of 10,000 for 0.25 TAC, liquidity locked forever. Built on Tacit; community project, not an official Tacit product.`
  : "Fixed-size fair mints that graduate into Tacit's AMM. Built on Tacit; community project, not an official Tacit product.";

export const viewport: Viewport = { themeColor: "#0b0b0c", colorScheme: "dark light" };

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "TacForge: fair launches on Tacit", template: "%s · TacForge" },
  description: DESCRIPTION,
  alternates: { canonical: "./" },
  openGraph: { type: "website", url: "./", siteName: "TacForge", title: "TacForge: fair launches on Tacit", description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: "TacForge: fair launches on Tacit", description: DESCRIPTION },
};

/** Dark is the default. A visitor who chose light keeps it; applied before first paint, so there's no flash. */
const THEME_SCRIPT = `try{if(localStorage.getItem("tf-theme")==="light")document.documentElement.dataset.theme="light"}catch(e){}`;

async function Banner() {
  const h = await head().catch(() => ({ live: false, chainId: siteConfig().chainId }));
  return <NetworkBanner head={h} />;
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  if (PRELAUNCH) {
    return (
      <html lang="en" className={`${sans.variable} ${display.variable} ${serif.variable} ${mono.variable}`} suppressHydrationWarning>
        <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
        <body>
          <a href="#main" className="skip">Skip to content</a>
          <PrelaunchFrame>{children}</PrelaunchFrame>
        </body>
      </html>
    );
  }
  const cfg = siteConfig();
  const clientCfg: ClientConfig = {
    chainId: cfg.chainId, rpcUrl: cfg.rpcUrl, factory: cfg.factory, treasury: cfg.treasury,
    experimentalPrivate: cfg.experimentalPrivate, experimentalGasless: cfg.experimentalGasless,
    relayerUrl: cfg.relayerUrl, activatorServiceUrl: cfg.activatorServiceUrl, explorer: cfg.explorer,
    live: ((cfg.network === "mainnet" && cfg.chainId === 1) || cfg.network === "sepolia") && !PREVIEW,
    preview: PREVIEW,
  };
  return (
    <html lang="en" className={`${sans.variable} ${display.variable} ${serif.variable} ${mono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body>
        <a href="#main" className="skip">Skip to content</a>
        <WalletProvider cfg={clientCfg}>
          {PREVIEW ? (
            <div className="test-banner preview-banner" role="note" aria-label="Preview notice">
              <div className="wrap"><span className="banner-tag" aria-hidden="true">PREVIEW</span><strong>{PREVIEW_BANNER}</strong></div>
            </div>
          ) : (
            <Suspense fallback={<NetworkBannerFallback />}>
              <Banner />
            </Suspense>
          )}
          <Header />
          <main id="main" className="wrap">{children}</main>
          <Footer cfg={cfg} preview={PREVIEW} owner={<Suspense fallback={<p className="small mute">Reading the Treasury owner…</p>}><FooterOwner /></Suspense>} />
        </WalletProvider>
      </body>
    </html>
  );
}
