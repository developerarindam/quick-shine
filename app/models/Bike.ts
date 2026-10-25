// models/Bike.ts
import mongoose from "mongoose";

const BikeSchema = new mongoose.Schema(
  {
    bikeNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    ownerName: {
      type: String,
    },
    phone: {
      type: String,
    },
    model: {
      type: String,
    },
    notes: {
      type: String,
    },
    // Set when the bike was first created by a sheet import
    importBatch: { type: String },
  },
  { timestamps: true }
);
BikeSchema.index({ bikeNumber: 1 });

export default mongoose.models.Bike || mongoose.model("Bike", BikeSchema);