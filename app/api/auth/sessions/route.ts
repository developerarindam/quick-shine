// The devices signed in to my account, and signing them out.
//   GET                      → list (newest activity first), the current one marked
//   DELETE ?id=<session id>  → sign out that device
//   DELETE ?others=1         → sign out every device except this one
import AuthSession from "@/app/models/AuthSession";
import { clearSessionCache, fail, ok, withAuth } from "@/app/lib/auth";
import { revokeOtherSessions, revokeSession } from "@/app/lib/session";

type Row = { _id: unknown; client: string; device?: string; ip?: string; createdAt: Date; lastUsedAt?: Date; expiresAt: Date };

export const GET = withAuth(null, async (_req, _ctx, user) => {
  const rows = await AuthSession.find({ user: user.id, revokedAt: null, expiresAt: { $gt: new Date() } })
    .select("client device ip createdAt lastUsedAt expiresAt")
    .sort({ lastUsedAt: -1 })
    .lean<Row[]>();
  return ok(rows.map((r) => ({ ...r, _id: String(r._id), current: String(r._id) === user.sid })));
});

export const DELETE = withAuth(null, async (req, _ctx, user) => {
  const params = new URL(req.url).searchParams;
  if (params.get("others")) {
    const count = await revokeOtherSessions(user.id, user.sid, "signed out from another device");
    clearSessionCache();
    return ok({ count });
  }
  const id = params.get("id");
  if (!id) return fail("Which device?");
  if (id === user.sid) return fail("Use Sign out to sign out of this device");
  await revokeSession(id, user.id, "signed out from another device");
  clearSessionCache();
  return ok({ count: 1 });
});
