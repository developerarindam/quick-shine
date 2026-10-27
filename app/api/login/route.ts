import { NextResponse, after } from "next/server";
import dbConnect from "@/app/lib/dbConnect";
import User from "@/app/models/User";
import { errorResponse, fail } from "@/app/lib/auth";
import { clearFailures, clientIp, lockedFor, recordFailure } from "@/app/lib/loginLimit";
import { requiredRoles, signChallenge } from "@/app/lib/twoFactor";
import { ACCESS_MINUTES, setAuthCookies, startSession } from "@/app/lib/session";
import { logActivity } from "@/app/lib/activity";
import type { Role } from "@/app/lib/roles";

// Wrong passwords allowed per window before that email (or device IP) is locked out for a while
const MAX_PER_EMAIL = 5;
const MAX_PER_IP = 20;

/**
 * { email, password }                → signs this device in: access + refresh cookies (web)
 * { email, password, client: "app" } → also returns { accessToken, refreshToken } for a mobile app:
 *     send `Authorization: Bearer <accessToken>`; when it expires (15 min) POST /api/auth/refresh
 *     with { refreshToken } to get a new pair.
 *
 * With two-step sign-in the password alone doesn't sign in: the answer is
 * { twoFactor: "verify" | "setup", challenge } and the code goes to POST /api/login/2fa.
 */
export async function POST(req: Request) {
  try {
    await dbConnect();
    const { email, password, client } = await req.json();

    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return fail("Enter your email and password");
    }

    const address = email.toLowerCase().trim();
    const keys = [
      { id: `email:${address}`, max: MAX_PER_EMAIL },
      { id: `ip:${clientIp(req)}`, max: MAX_PER_IP },
    ];
    const note = (status: number, action: string, user?: { _id: unknown; name: string; role: string } | null) =>
      after(() =>
        logActivity({
          user: user ? { id: String(user._id), name: user.name, role: user.role as Role } : null,
          name: user ? undefined : address,
          method: "LOGIN",
          path: "/api/login",
          status,
          action,
          detail: { email: address, client: client === "app" ? "app" : "web" },
          req,
        })
      );

    const wait = await lockedFor(keys);
    if (wait) note(429, "login_locked");
    if (wait) return fail(`Too many wrong attempts. Try again in ${wait} minute${wait > 1 ? "s" : ""}.`, 429);

    const user = await User.findOne({ email: address }).select("+password");
    if (!user || !(await user.comparePassword(password))) {
      await recordFailure(keys.map((k) => k.id));
      note(401, "login_failed", user);
      return fail("Invalid email or password", 401);
    }

    if (user.status !== "Active") {
      note(403, "login_disabled", user);
      return fail("Your account is disabled. Contact the studio owner.", 403);
    }

    await clearFailures(keys[0].id);
    const app = client === "app";

    // Two-step sign-in: switched on for this account, or required for the role but not set up yet
    const mustSetUp = !user.twoFactorEnabled && (await requiredRoles()).includes(user.role);
    if (user.twoFactorEnabled || mustSetUp) {
      const mode = user.twoFactorEnabled ? "verify" : "setup";
      const challenge = signChallenge({ id: String(user._id), v: user.tokenVersion || 0, client: app ? "app" : "web", mode });
      return NextResponse.json({ success: true, twoFactor: mode, challenge });
    }

    note(200, "login", user);
    const tokens = await startSession(user, req, app ? "app" : "web");
    const response = NextResponse.json(
      {
        success: true,
        message: "Login successful",
        ...(app ? { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresIn: ACCESS_MINUTES * 60 } : {}),
      },
      { status: 200 }
    );
    return setAuthCookies(response, tokens);
  } catch (err) {
    return errorResponse(err);
  }
}
