// Second sign-in step (after the password was right). Body always carries the `challenge`
// from POST /api/login.
//   { challenge, code }              → code from the authenticator app (or a backup code) → signed in
//   { challenge, action: "setup" }   → role requires two-step but it isn't set up: QR code to scan
//   { challenge, code } (setup mode) → first code confirms setup → signed in + backup codes (shown once)
import { NextResponse, after } from "next/server";
import dbConnect from "@/app/lib/dbConnect";
import User from "@/app/models/User";
import { errorResponse, fail } from "@/app/lib/auth";
import { logActivity } from "@/app/lib/activity";
import { clearFailures, lockedFor, recordFailure } from "@/app/lib/loginLimit";
import { ACCESS_MINUTES, setAuthCookies, startSession } from "@/app/lib/session";
import { beginSetup, checkCode, finishSetup, verifyChallenge } from "@/app/lib/twoFactor";
import { newTotpSecret } from "@/app/lib/totp";
import type { Role } from "@/app/lib/roles";

const MAX_CODE_TRIES = 5;

export async function POST(req: Request) {
  try {
    await dbConnect();
    const body = await req.json().catch(() => ({}));
    const challenge = verifyChallenge(body.challenge);
    if (!challenge) return fail("This sign-in took too long. Enter your password again.", 401);

    const user = await User.findById(challenge.id).select("+twoFactor");
    if (!user || user.status !== "Active" || (user.tokenVersion || 0) !== challenge.v) {
      return fail("Enter your password again.", 401);
    }

    const note = (status: number, action: string) =>
      after(() =>
        logActivity({
          user: { id: String(user._id), name: user.name, role: user.role as Role },
          method: "LOGIN",
          path: "/api/login/2fa",
          status,
          action,
          detail: { client: challenge.client },
          req,
        })
      );

    // set-up during sign-in (role requires it)
    if (body.action === "setup") {
      if (challenge.mode !== "setup") return fail("Two-step sign-in is already set up");
      return NextResponse.json({ success: true, data: await beginSetup(user, newTotpSecret()) });
    }

    const limitKey = `2fa:${user._id}`;
    const wait = await lockedFor([{ id: limitKey, max: MAX_CODE_TRIES }]);
    if (wait) {
      note(429, "2fa_locked");
      return fail(`Too many wrong codes. Try again in ${wait} minute${wait > 1 ? "s" : ""}.`, 429);
    }

    let backupCodes: string[] | undefined;
    let method: "app" | "backup" | "setup" | null;
    if (challenge.mode === "setup") {
      backupCodes = (await finishSetup(user, String(body.code || ""))) || undefined;
      method = backupCodes ? "setup" : null;
    } else {
      method = await checkCode(user, String(body.code || ""));
    }
    if (!method) {
      await recordFailure([limitKey]);
      note(401, "2fa_failed");
      return fail("That code isn't right. Check the app and try again.", 401);
    }
    await clearFailures(limitKey);
    note(200, method === "backup" ? "login_backup_code" : method === "setup" ? "login_2fa_setup" : "login_2fa");

    const tokens = await startSession(user, req, challenge.client);
    const res = NextResponse.json({
      success: true,
      message: "Login successful",
      ...(backupCodes ? { backupCodes } : {}),
      ...(method === "backup" ? { backupCodesLeft: user.twoFactor?.backupCodes.length ?? 0 } : {}),
      ...(challenge.client === "app" ? { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresIn: ACCESS_MINUTES * 60 } : {}),
    });
    return setAuthCookies(res, tokens);
  } catch (err) {
    return errorResponse(err);
  }
}
