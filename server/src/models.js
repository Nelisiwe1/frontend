const mongoose = require("mongoose");

const counterSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    prefix: { type: String, required: true, trim: true, uppercase: true, maxlength: 3 },
    description: { type: String, trim: true, default: "" },
    active: { type: Boolean, default: true },
    // Daily ticket numbering: seq resets when seqDate changes.
    seq: { type: Number, default: 0 },
    seqDate: { type: String, default: "" },
  },
  { timestamps: true }
);

const STATUSES = ["waiting", "serving", "done", "skipped", "cancelled"];

const ticketSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    number: { type: Number, required: true },
    day: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    studentNumber: { type: String, trim: true, default: "", maxlength: 30 },
    counter: { type: mongoose.Schema.Types.ObjectId, ref: "Counter", required: true, index: true },
    status: { type: String, enum: STATUSES, default: "waiting", index: true },
    desk: { type: String, default: "" },
    servedBy: { type: String, default: "" },
    servedById: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    // Position in line; normally the booking time, moved forward when a skipped ticket is put back.
    queuedAt: { type: Date, default: Date.now, index: true },
    calledAt: Date,
    completedAt: Date,
  },
  { timestamps: true }
);

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true, lowercase: true },
    email: { type: String, unique: true, sparse: true, trim: true, lowercase: true },
    displayName: { type: String, trim: true, default: "" },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ["student", "staff", "admin"], default: "student" },
    passwordResetTokenHash: { type: String, default: undefined },
    passwordResetExpiresAt: { type: Date, default: undefined },
  },
  { timestamps: true }
);

userSchema.methods.toPublic = function () {
  return {
    _id: this._id,
    username: this.username,
    email: this.email,
    displayName: this.displayName || this.username,
    role: this.role,
  };
};

module.exports = {
  Counter: mongoose.model("Counter", counterSchema),
  Ticket: mongoose.model("Ticket", ticketSchema),
  User: mongoose.model("User", userSchema),
  STATUSES,
};
