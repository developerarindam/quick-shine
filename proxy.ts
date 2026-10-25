import { NextResponse } from "next/server";
import { NextRequest } from "next/server";
import jwt from "jsonwebtoken";

// 🔐 Access token validation (must belong to a signed-in device — older tokens don't count)
function isValidToken(token: string): boolean {
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET as string, { algorithms: ["HS256"] }) as { sid?: string };
    return !!decoded.sid;
  } catch {
    return false;
  }
}

export function proxy(req: NextRequest) {
  const token = req.cookies.get("token")?.value;
  const refresh = req.cookies.get("rt")?.value;
  const { pathname, search } = req.nextUrl;

  const isAuthPage = pathname.startsWith("/login");
  const isProtectedRoute = pathname.startsWith("/dashboard");

  const isAuthenticated = token && isValidToken(token);

  // Access token expired (15 min) but the device is still signed in → get a new one and come back
  if (!isAuthenticated && refresh && (isProtectedRoute || isAuthPage)) {
    const url = new URL("/api/auth/refresh", req.url);
    url.searchParams.set("next", isAuthPage ? "/dashboard" : pathname + search);
    return NextResponse.redirect(url);
  }

  // 🔒 Block login if already logged in
  if (isAuthenticated && isAuthPage) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }

  // 🔒 Protect dashboard routes
  if (!isAuthenticated && isProtectedRoute) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  return NextResponse.next();
}

// 🎯 Route targeting
export const config = {
  matcher: ["/dashboard/:path*", "/login"],
};