import { ImageResponse } from "next/og";
import { ogFonts } from "@/lib/og-fonts";

export const alt = "TacForge: fair launches on Tacit. No presale, no team tokens, locked liquidity. Built on Tacit; community project, not an official Tacit product.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const INK = "#ececea", MUTE = "#9b9b96", HAIR = "#2a2a2b", EMBER = "#ff6b21";

/** Link preview in the site's look: near-black, hairlines, display face, mono figures, ember only on the progress. */
export default async function Image() {
  const cell = (k: string, v: string, first = false) => (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: first ? "20px 24px 20px 0" : "20px 24px", borderLeft: first ? "none" : `1px solid ${HAIR}` }}>
      <div style={{ fontFamily: "Mono", fontSize: 20, color: MUTE, letterSpacing: 2 }}>{k}</div>
      <div style={{ fontFamily: "Mono", fontSize: 44, color: INK, marginTop: 6 }}>{v}</div>
    </div>
  );
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#0b0b0c", color: INK, padding: "64px 72px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <div style={{ fontFamily: "Display", fontSize: 44, letterSpacing: -1.5 }}>TacForge</div>
          <div style={{ fontFamily: "Mono", fontSize: 20, color: MUTE, letterSpacing: 2 }}>BUILT ON TACIT · LAUNCHES COMING SOON</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontFamily: "Display", fontSize: 72, lineHeight: 1.02, letterSpacing: -3 }}>Fair launches on Tacit.</div>
          <div style={{ fontFamily: "Display", fontSize: 72, lineHeight: 1.02, letterSpacing: -3, color: MUTE }}>No presale, no team tokens,</div>
          <div style={{ fontFamily: "Display", fontSize: 72, lineHeight: 1.02, letterSpacing: -3, color: MUTE }}>locked liquidity.</div>
          <div style={{ display: "flex", height: 8, background: HAIR, marginTop: 32 }}>
            <div style={{ width: "68%", background: EMBER }} />
          </div>
        </div>
        <div style={{ display: "flex", borderTop: `1px solid ${HAIR}`, borderBottom: `1px solid ${HAIR}` }}>
          {cell("SUPPLY", "21M", true)}{cell("SPLIT", "50/50")}{cell("TEAM", "0%")}{cell("PER MINT", "0.25 TAC")}
        </div>
      </div>
    ),
    { ...size, fonts: await ogFonts() },
  );
}
