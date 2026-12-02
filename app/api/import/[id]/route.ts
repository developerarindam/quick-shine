// Undo an import: removes its jobs, and the bikes it created that have no other jobs.
// A one-day upload that replaced an earlier one puts the earlier jobs back.
import Bike from "@/app/models/Bike";
import ServiceEntry from "@/app/models/ServiceEntry";
import ImportBatch from "@/app/models/ImportBatch";
import { fail, ok, withAuth } from "@/app/lib/auth";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = withAuth<Ctx>(["ADMIN"], async (_req, { params }) => {
  const { id } = await params;
  const batch = await ImportBatch.findById(id);
  if (!batch) return fail("Import not found", 404);
  if (batch.undoneAt) return fail("This import was already undone", 409);

  const jobs = await ServiceEntry.deleteMany({ importBatch: id });
  // put back the earlier upload's jobs this one replaced (unless that upload was undone itself)
  let replaced = (batch.replaced || []) as { importBatch?: string }[];
  const fromBatches = [...new Set(replaced.map((j) => j.importBatch).filter(Boolean))];
  const undone = new Set((await ImportBatch.find({ _id: { $in: fromBatches }, undoneAt: { $ne: null } }).select("_id").lean()).map((b) => String(b._id)));
  replaced = replaced.filter((j) => !j.importBatch || !undone.has(j.importBatch));
  if (replaced.length) await ServiceEntry.collection.insertMany(replaced as Record<string, unknown>[]);
  const created = await Bike.find({ importBatch: id }).select("_id").lean();
  let bikesRemoved = 0;
  for (const b of created) {
    if (!(await ServiceEntry.exists({ bikeId: b._id }))) {
      await Bike.deleteOne({ _id: b._id });
      bikesRemoved++;
    }
  }
  batch.undoneAt = new Date();
  await batch.save();
  return ok({ jobsRemoved: jobs.deletedCount, bikesRemoved, jobsRestored: replaced.length });
});
