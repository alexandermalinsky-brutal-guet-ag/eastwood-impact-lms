import NextAuth from "next-auth";

import { authConfig } from "@/auth.config";

const { auth } = NextAuth(authConfig);

/**
 * Open to anyone. The showcase holds only what a student asked to publish and
 * a coach agreed to; the reminder job checks its own secret; a phone fetches
 * the manifest without cookies.
 */
const PUBLIC_PREFIXES = ["/signin", "/api/auth", "/showcase", "/api/cron", "/manifest.webmanifest"];

export default auth((req) => {
  const { pathname } = req.nextUrl;
  const isPublic =
    pathname === "/" || PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!req.auth && !isPublic) {
    const signin = new URL("/signin", req.nextUrl.origin);
    signin.searchParams.set("next", pathname + req.nextUrl.search);
    return Response.redirect(signin);
  }

  if (req.auth && pathname === "/signin") {
    return Response.redirect(new URL("/dashboard", req.nextUrl.origin));
  }
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|webp)$).*)"],
};
