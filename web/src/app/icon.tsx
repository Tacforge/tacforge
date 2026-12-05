import { ImageResponse } from "next/og";
import { ogFonts } from "@/lib/og-fonts";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

/** Favicon: the "T" of TacForge over a short ember bar (a mint in progress), on the site's near-black. */
export default async function Icon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#0b0b0c", borderRadius: 8 }}>
        <div style={{ fontFamily: "Display", fontSize: 48, color: "#ececea", lineHeight: 1, marginTop: -4 }}>T</div>
        <div style={{ width: 36, height: 6, background: "#ff6b21", marginTop: 2 }} />
      </div>
    ),
    { ...size, fonts: await ogFonts() },
  );
}
