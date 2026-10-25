// Swap a refresh token for a new access token (+ a new refresh token).
//   POST  — the web app (refresh cookie) or a mobile app ({ refreshToken } in the body)
//   GET   — ?next=/dashboard/... used by the proxy when a page is opened with an expired
//           access token: refreshes and sends the browser on, or to /login
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import dbConnect from "@/app/lib/dbConnect";
import User from "@/app/models/User";
import { errorResponse, fail } from "@/app/lib/auth";
import { ACCESS_MINUTES, REFRESH_COOKIE, clearAuthCookies, refreshSession, setAuthCookies } from "@/app/lib/session";

const loadUser = (id: string) => User.findById(id).select("role status tokenVersion").lean<{ _id: unknown; role: string; status: string; tokenVersion?: number }>();

export async function POST(req: Request) {
  try {
    await dbConnect();
    const body = await req.json().catch(() => ({}));
    const fromApp = typeof body?.refreshToken === "string" && body.refreshToken;
    const token = fromApp || (await cookies()).get(REFRESH_COOKIE)?.value;
    if (!token) return fail("Please sign in again", 401);

    const result = await refreshSession(token, req, loadUser);
    if (!result.ok) return clearAuthCookies(fail("Please sign in again", 401));

    const { tokens } = result;
    const res = NextResponse.json({
      success: true,
      ...(fromApp ? { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? token, expiresIn: ACCESS_MINUTES * 60 } : {}),
    });
    return setAuthCookies(res, tokens);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const raw = url.searchParams.get("next") || "/dashboard";
  // only ever send the browser to a page of this app
  const next = raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/api/") ? raw : "/dashboard";
  try {
    await dbConnect();
    const token = (await cookies()).get(REFRESH_COOKIE)?.value;
    const result = token ? await refreshSession(token, req, loadUser) : null;
    if (!result?.ok) return clearAuthCookies(NextResponse.redirect(new URL("/login", url)));
    return setAuthCookies(NextResponse.redirect(new URL(next.startsWith("/login") ? "/dashboard" : next, url)), result.tokens);
  } catch {
    return NextResponse.redirect(new URL("/login", url));
  }
}
