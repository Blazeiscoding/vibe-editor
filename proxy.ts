import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/auth";

import {
  DEFAULT_LOGIN_REDIRECT,
  apiAuthPrefix,
  publicRoutes,
  authRoutes,
} from "@/routes";

export default async function proxy(req: NextRequest) {
  const { nextUrl } = req;
  
  try {
    const session = await auth.api.getSession({
      headers: req.headers as unknown as Headers,
    });
    const isLoggedIn = !!session;

    const isApiAuthRoute = nextUrl.pathname.startsWith(apiAuthPrefix);

    const isPublicRoute = publicRoutes.includes(nextUrl.pathname);

    const isAuthRoute = authRoutes.includes(nextUrl.pathname);

    if (isApiAuthRoute) {
      return NextResponse.next();
    }

    if (isAuthRoute) {
      if (isLoggedIn) {
        return NextResponse.redirect(new URL(DEFAULT_LOGIN_REDIRECT, nextUrl));
      }
      return NextResponse.next();
    }

    if (!isLoggedIn && !isPublicRoute) {
      return unauthenticated(req);
    }

    return NextResponse.next();
  } catch {
    // If auth check fails, allow public routes
    if (publicRoutes.includes(nextUrl.pathname)) {
      return NextResponse.next();
    }
    return unauthenticated(req);
  }
}

/**
 * API callers get a 401 JSON error they can handle; pages redirect to sign-in.
 */
function unauthenticated(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/auth/sign-in", req.nextUrl));
}

export const config = {
  // copied from clerk
  matcher: ["/((?!.+\\.[\\w]+$|_next).*)", "/", "/(api|trpc)(.*)"],
};
