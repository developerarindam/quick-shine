// Studio-wide settings the app needs on every phone
import { ok, withAuth } from "@/app/lib/auth";
import { onlinePayee, setOnlinePayee } from "@/app/lib/jobEntry";

export const GET = withAuth(null, async () => ok({ onlinePayee: await onlinePayee() }));

/** Super Admin: { onlinePayeeId } — whose account receives online payments from now on */
export const PUT = withAuth(["ADMIN"], async (req) => {
  const { onlinePayeeId } = await req.json();
  return ok({ onlinePayee: await setOnlinePayee(String(onlinePayeeId || "")) });
});
