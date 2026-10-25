import { NextResponse, after } from "next/server";
import { cookies } from "next/headers";
import dbConnect from "@/app/lib/dbConnect";
import { clearSessionCache, getSessionUser } from "@/app/lib/auth";
import { logActivity } from "@/app/lib/activity";
import { REFRESH_COOKIE, clearAuthCookies, revokeByRefreshToken, revokeSession } from "@/app/lib/session";

/** Signs this device out: its session is revoked (both tokens stop working) and the cookies cleared. */
export async function POST(req: Request) {
  const response = NextResponse.json({ success: true, message: "Logout successful" }, { status: 200 });

  try {
    await dbConnect();
    const user = await getSessionUser();
    if (user?.sid) await revokeSession(user.sid, user.id, "signed out");
    // the access token may already have expired — the refresh token still identifies the device
    const body = await req.json().catch(() => ({}));
    const refresh = (typeof body?.refreshToken === "string" && body.refreshToken) || (await cookies()).get(REFRESH_COOKIE)?.value;
    if (refresh) await revokeByRefreshToken(refresh, "signed out");
    clearSessionCache();
    if (user) after(() => logActivity({ user, method: "LOGOUT", path: "/api/logout", status: 200, action: "logout", req }));
  } catch {
    // signing out must always work
  }

  return clearAuthCookies(response);
}
