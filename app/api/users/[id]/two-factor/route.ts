// Super Admin: reset someone's two-step sign-in (lost phone). They're signed out everywhere and,
// if their role requires it, set it up again at their next sign-in.
import User from "@/app/models/User";
import { clearSessionCache, fail, ok, withAuth } from "@/app/lib/auth";
import { revokeOtherSessions } from "@/app/lib/session";
import { turnOff } from "@/app/lib/twoFactor";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = withAuth<Ctx>(["ADMIN"], async (_req, { params }, admin) => {
  const { id } = await params;
  if (id === admin.id) return fail("Turn yours off from My profile");
  const user = await User.findById(id).select("+twoFactor name");
  if (!user) return fail("User not found", 404);
  await turnOff(user);
  await revokeOtherSessions(id, undefined, "two-step sign-in reset");
  clearSessionCache();
  return ok({ _id: id, name: user.name });
});
