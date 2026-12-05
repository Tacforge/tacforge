import { NextResponse, type NextRequest } from "next/server";

/** In pre-launch mode every page except the home page redirects home, so no chain-reading page is ever served. */
export function proxy(req: NextRequest) {
  if (process.env.PRELAUNCH !== "1" || req.nextUrl.pathname === "/") return NextResponse.next();
  return NextResponse.redirect(new URL("/", req.url));
}

export const config = {
  matcher: ["/((?!_next/|favicon.ico|opengraph-image|twitter-image).*)"],
};
