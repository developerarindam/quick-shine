// models/Service.ts
import mongoose from "mongoose";

const ServiceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    price: {
      type: Number,
      required: true,
    },

    // Price when taken together with any other service in the same job (e.g. Foam Wash ₹99 in a combo)
    comboPrice: {
      type: Number,
      min: 0,
    },

    category: {
      type: String,
      enum: ["basic", "premium", "addon"],
      default: "basic",
    },

    // Short code, e.g. FW, CCL — every service has its own (checked by the API, unique index
    // below). Used in sheets and the importer.
    code: {
      type: String,
      trim: true,
      uppercase: true,
    },

    description: {
      type: String,
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    duration: {
      type: Number, // in minutes (optional)
    },

    icon: {
      type: String, // for UI (optional)
    },

    // Inventory used each time this service is done — deducted automatically when a job is saved
    consumes: [
      {
        item: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryItem", required: true },
        qty: { type: Number, required: true, min: 0 },
      },
    ],

    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

// Index for faster filtering
ServiceSchema.index({ isActive: 1, category: 1 });

// no two services may share a code (services without one don't count)
ServiceSchema.index({ code: 1 }, { unique: true, partialFilterExpression: { code: { $type: "string" } } });

export default mongoose.models.Service ||
  mongoose.model("Service", ServiceSchema);