// Server side: service catalog helpers.
import Service from "@/app/models/Service";

/** Codes other services already use (all, including hidden ones). */
export async function codesInUse(exceptId?: string) {
  const rows = await Service.find(exceptId ? { _id: { $ne: exceptId } } : {}).select("code").lean<{ code?: string }[]>();
  return rows.map((r) => r.code).filter(Boolean) as string[];
}
