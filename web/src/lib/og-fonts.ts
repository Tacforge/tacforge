import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** The display and mono faces as TTF for next/og (it can't read woff2). Rendered at build time. */
export async function ogFonts() {
  const dir = join(process.cwd(), "src/fonts");
  const [display, mono] = await Promise.all([readFile(join(dir, "og-bricolage-600.ttf")), readFile(join(dir, "og-plex-mono-500.ttf"))]);
  return [
    { name: "Display", data: display, weight: 600 as const, style: "normal" as const },
    { name: "Mono", data: mono, weight: 500 as const, style: "normal" as const },
  ];
}
