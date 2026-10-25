import Bike from "@/app/models/Bike";
import { fail, ok, withAuth } from "@/app/lib/auth";
import { vehicleNumberPattern, vehicleSearchKey } from "@/app/lib/bikeSearch";

export const GET = withAuth(null, async (req) => {
  const vehicleNo = vehicleSearchKey(new URL(req.url).searchParams.get("vehicleNo"));
  if (!vehicleNo) return fail("vehicleNo is required");

  // "WB02AB" matches "WB 02 AB 1234" / "WB-02-AB-5678" — spaces and dashes ignored
  const result = await Bike.find({ bikeNumber: vehicleNumberPattern(vehicleNo) }).sort({ updatedAt: -1 }).limit(6).lean();

  return ok(result);
});
