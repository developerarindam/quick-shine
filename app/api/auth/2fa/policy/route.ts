// Which roles must use two-step sign-in — Super Admin only. People in those roles who haven't
// set it up are asked to at their next sign-in.
import User from "@/app/models/User";
import { ok, withAuth } from "@/app/lib/auth";
import { requiredRoles, setRequiredRoles } from "@/app/lib/twoFactor";

async function summary(roles: string[]) {
  const people = await User.find({ status: "Active" }).select("name role twoFactorEnabled").sort({ name: 1 }).lean();
  return { roles, people: people.map((p) => ({ _id: String(p._id), name: p.name, role: p.role, enabled: !!p.twoFactorEnabled })) };
}

export const GET = withAuth(["ADMIN"], async () => ok(await summary(await requiredRoles())));

/** { roles: ["ADMIN", "MANAGER"] } */
export const PUT = withAuth(["ADMIN"], async (req) => ok(await summary(await setRequiredRoles((await req.json()).roles))));
