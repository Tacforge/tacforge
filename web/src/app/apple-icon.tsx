import { ImageResponse } from "next/og";
import { ogFonts } from "@/lib/og-fonts";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Home-screen icon: the favicon, larger. iOS rounds the corners itself. */
export default async function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#0b0b0c" }}>
        <div style={{ fontFamily: "Display", fontSize: 128, color: "#ececea", lineHeight: 1, marginTop: -8 }}>T</div>
        <div style={{ width: 96, height: 14, background: "#ff6b21", marginTop: 6 }} />
      </div>
    ),
    { ...size, fonts: await ogFonts() },
  );
}
