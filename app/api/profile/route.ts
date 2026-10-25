import User from "@/app/models/User";
import AuthSession from "@/app/models/AuthSession";
import { clearSessionCache, fail, ok, withAuth } from "@/app/lib/auth";
import { revokeOtherSessions, setAuthCookies, signAccess } from "@/app/lib/session";

// Update own name/phone, and optionally change password (requires the current one).
// A new password signs out every other device; this one gets a fresh session.
export const PUT = withAuth(null, async (req, _ctx, session) => {
  const { name, phone, currentPassword, newPassword } = await req.json();

  const user = await User.findById(session.id).select("+password");
  if (!user) return fail("User not found", 404);

  if (name !== undefined) {
    if (!String(name).trim()) return fail("Name is required");
    user.name = String(name).trim();
  }
  if (phone !== undefined) user.phone = String(phone).trim();

  if (newPassword) {
    if (String(newPassword).length < 8) return fail("New password must be at least 8 characters");
    if (typeof currentPassword !== "string" || !currentPassword || !(await user.comparePassword(currentPassword))) {
      return fail("Current password is incorrect");
    }
    user.password = newPassword;
  }

  await user.save();
  const profile = { id: String(user._id), name: user.name, email: user.email, phone: user.phone, role: user.role };
  if (!newPassword || !session.sid) {
    clearSessionCache();
    return ok(profile);
  }

  // new password: every other device is signed out; this one carries on with the new token version
  await revokeOtherSessions(String(user._id), session.sid, "password changed");
  await AuthSession.updateOne({ _id: session.sid }, { $set: { tokenVersion: user.tokenVersion } });
  clearSessionCache();
  const accessToken = signAccess(user, session.sid);
  return setAuthCookies(ok(profile, { accessToken }), { accessToken });
});
