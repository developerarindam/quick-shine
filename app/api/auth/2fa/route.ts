// My two-step sign-in (My profile).
//   GET                                   → { enabled, required, backupCodesLeft, enabledAt }
//   POST { action: "setup" }              → new QR code to scan (not on until confirmed)
//   POST { action: "enable", code }       → confirm with the first code → backup codes (shown once)
//   POST { action: "backup", code }       → new backup codes (needs a current code)
//   POST { action: "disable", password }  → turn off (not when the studio requires it for my role)
import User from "@/app/models/User";
import { fail, ok, withAuth } from "@/app/lib/auth";
import { beginSetup, checkCode, finishSetup, replaceBackupCodes, requiredRoles, turnOff } from "@/app/lib/twoFactor";
import { newTotpSecret } from "@/app/lib/totp";

export const GET = withAuth(null, async (_req, _ctx, session) => {
  const user = await User.findById(session.id).select("+twoFactor").lean<{ twoFactorEnabled?: boolean; twoFactor?: { backupCodes?: string[]; enabledAt?: Date } }>();
  return ok({
    enabled: !!user?.twoFactorEnabled,
    required: (await requiredRoles()).includes(session.role),
    backupCodesLeft: user?.twoFactor?.backupCodes?.length ?? 0,
    enabledAt: user?.twoFactor?.enabledAt || null,
  });
});

export const POST = withAuth(null, async (req, _ctx, session) => {
  const { action, code, password } = await req.json();
  const user = await User.findById(session.id).select("+twoFactor +password");
  if (!user) return fail("User not found", 404);

  switch (action) {
    case "setup":
      if (user.twoFactorEnabled) return fail("Two-step sign-in is already on");
      return ok(await beginSetup(user, newTotpSecret()));

    case "enable": {
      if (user.twoFactorEnabled) return fail("Two-step sign-in is already on");
      const backupCodes = await finishSetup(user, String(code || ""));
      if (!backupCodes) return fail("That code isn't right. Check the app and try again.");
      return ok({ enabled: true, backupCodes });
    }

    case "backup":
      if (!(await checkCode(user, String(code || "")))) return fail("That code isn't right. Check the app and try again.");
      return ok({ backupCodes: await replaceBackupCodes(user) });

    case "disable":
      if ((await requiredRoles()).includes(session.role)) return fail("The studio requires two-step sign-in for your role", 403);
      if (typeof password !== "string" || !(await user.comparePassword(password))) return fail("Password is incorrect");
      await turnOff(user);
      return ok({ enabled: false });

    default:
      return fail("Unknown action");
  }
});
