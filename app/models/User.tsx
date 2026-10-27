import mongoose, {
  Schema,
  model,
  models,
  Document,
  Model,
} from "mongoose";
import bcrypt from "bcryptjs";

/* =========================
   1️⃣ Interface Definition
========================= */

export interface IUser extends Document {
  name: string;
  email: string;
  phone?: string;
  password: string;
  role: "ADMIN" | "MANAGER" | "USER";
  status: "Active" | "Inactive";
  pay?: { type: "daily" | "hourly" | "monthly"; rate: number };
  tokenVersion: number;
  twoFactorEnabled: boolean;
  twoFactor?: { secret?: string; pendingSecret?: string; backupCodes: string[]; lastStep?: number; enabledAt?: Date };
  createdAt: Date;
  updatedAt: Date;

  comparePassword(password: string): Promise<boolean>;
}

/* =========================
   2️⃣ Schema Definition
========================= */

const UserSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },

    phone: {
      type: String,
      trim: true,
    },

    password: {
      type: String,
      required: true,
      select: false, // 🔐 never returned by default
    },

    role: {
      type: String,
      enum: ["ADMIN", "MANAGER", "USER"],
      default: "USER",
    },

    status: {
      type: String,
      enum: ["Active", "Inactive"],
      default: "Active",
    },

    // Payroll: how this person is paid (set by the Super Admin)
    pay: {
      type: { type: String, enum: ["daily", "hourly", "monthly"] },
      rate: { type: Number, min: 0 },
    },

    // Bumped to sign this person out everywhere (password / role change, account disabled)
    tokenVersion: {
      type: Number,
      default: 0,
    },

    // Two-step sign-in with an authenticator app
    twoFactorEnabled: {
      type: Boolean,
      default: false,
    },
    twoFactor: {
      type: new Schema(
        {
          secret: String, // base32, shared with the authenticator app
          pendingSecret: String, // while setting up, before the first code is confirmed
          backupCodes: { type: [String], default: [] }, // sha256 of the unused one-time codes
          lastStep: Number, // last 30-second window used — a code can't be used twice
          enabledAt: Date,
        },
        { _id: false }
      ),
      select: false, // 🔐 never returned by default
    },
  },
  {
    timestamps: true,
  }
);

/* =========================
   3️⃣ Pre-Save Hook (Hash Password)
========================= */

UserSchema.pre<IUser>("save", async function () {
  if (!this.isNew && (this.isModified("password") || this.isModified("role") || (this.isModified("status") && this.status !== "Active"))) {
    this.tokenVersion = (this.tokenVersion || 0) + 1;
  }
  if (!this.isModified("password")) return;

  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
});

/* =========================
   4️⃣ Instance Method (Password Compare)
========================= */

UserSchema.methods.comparePassword = async function (
  password: string
): Promise<boolean> {
  return bcrypt.compare(password, this.password);
};

/* =========================
   5️⃣ Safe Model Export (Prevents Recompile Error)
========================= */

const User: Model<IUser> =
  models.User || model<IUser>("User", UserSchema);

export default User;