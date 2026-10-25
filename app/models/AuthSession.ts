// models/AuthSession.ts — one signed-in device. Holds the hash of its refresh token
// (never the token itself). Removed automatically after it expires.
import mongoose from "mongoose";

const AuthSessionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    refreshHash: { type: String, required: true, index: true },
    // the previous refresh token — a second use of it means it was copied, so the device is signed out
    prevHash: { type: String, index: true },
    rotatedAt: Date,
    tokenVersion: { type: Number, default: 0 },
    client: { type: String, enum: ["web", "app"], default: "web" },
    device: String, // user agent
    ip: String,
    lastUsedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
    revokedReason: String,
  },
  { timestamps: true }
);

AuthSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const AuthSession = mongoose.models.AuthSession || mongoose.model("AuthSession", AuthSessionSchema);
export default AuthSession;
