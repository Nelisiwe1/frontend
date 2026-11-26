const express = require("express");
const mongoose = require("mongoose");
const crypto = require("crypto");
const { Counter, Ticket, User } = require("./models");
const { signToken, requireRole, hashPassword, checkPassword } = require("./auth");
const { today, nextNumber, formatCode, describeTicket, publicQueue } = require("./queue");
const { dayStats } = require("./stats");

// Wraps async handlers so thrown errors reach the error middleware.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const isId = (id) => mongoose.isValidObjectId(id);
const clean = (v, max = 80) => (typeof v === "string" ? v.trim().slice(0, max) : "");

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

module.exports = function buildRoutes(io) {
  const r = express.Router();
  const staff = requireRole("staff", "admin");
  const admin = requireRole("admin");
  const signedIn = requireRole();

  const broadcast = (extra) => io.emit("queueUpdate", extra || {});

  async function loadTicket(id) {
    if (!isId(id)) throw new HttpError(404, "Ticket not found.");
    const t = await Ticket.findById(id);
    if (!t) throw new HttpError(404, "Ticket not found.");
    return t;
  }

  async function loadCounter(id) {
    if (!isId(id)) throw new HttpError(404, "Service counter not found.");
    const c = await Counter.findById(id);
    if (!c) throw new HttpError(404, "Service counter not found.");
    return c;
  }

  // ---------- Health ----------
  r.get("/health", (req, res) => res.json({ ok: true }));

  // ---------- Auth ----------
  r.post(
    "/auth/login",
    wrap(async (req, res) => {
      const username = clean(req.body.username).toLowerCase();
      const password = typeof req.body.password === "string" ? req.body.password : "";
      const user = username && (await User.findOne({ username }));
      if (!user || !(await checkPassword(password, user.passwordHash))) {
        throw new HttpError(401, "Wrong username or password.");
      }
      res.json({ token: signToken(user), user: user.toPublic() });
    })
  );

  r.post(
    "/auth/signup",
    wrap(async (req, res) => {
      const username = clean(req.body.username, 40).toLowerCase();
      const email = clean(req.body.email, 254).toLowerCase();
      const displayName = clean(req.body.displayName, 60);
      const password = typeof req.body.password === "string" ? req.body.password : "";
      const role = req.body.role === "staff" ? "staff" : "student";
      if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
        throw new HttpError(400, "Username must be 3+ characters: letters, numbers, . _ -");
      }
      if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
      if (!displayName) throw new HttpError(400, "Please enter your name.");
      if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters.");
      if (role === "staff" && (!process.env.STAFF_SIGNUP_CODE || req.body.inviteCode !== process.env.STAFF_SIGNUP_CODE)) {
        throw new HttpError(403, "A valid staff invite code is required.");
      }
      if (await User.findOne({ $or: [{ username }, { email }] })) {
        throw new HttpError(409, "That username or email is already registered.");
      }
      const user = await User.create({ username, email, displayName, passwordHash: await hashPassword(password), role });
      res.status(201).json({ token: signToken(user), user: user.toPublic() });
    })
  );

  r.post(
    "/auth/forgot-password",
    wrap(async (req, res) => {
      const email = clean(req.body.email, 254).toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
      if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
        throw new HttpError(503, "Password reset email is not configured. Ask an administrator to configure email delivery.");
      }
      const user = await User.findOne({ email });
      const generic = { message: "If an account uses that email, a password reset link will be sent." };
      if (!user) return res.json(generic);
      const token = crypto.randomBytes(32).toString("hex");
      user.passwordResetTokenHash = crypto.createHash("sha256").update(token).digest("hex");
      user.passwordResetExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
      await user.save();
      const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
      const resetUrl = `${appUrl}/#/reset-password?token=${encodeURIComponent(token)}`;
      try {
        const mail = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: process.env.EMAIL_FROM,
            to: [user.email],
            subject: "Reset your Smart Queue password",
            text: `Use this link within 30 minutes to reset your password: ${resetUrl}`,
            html: `<p>Use this link within 30 minutes to reset your Smart Queue password:</p><p><a href="${resetUrl}">Reset password</a></p>`,
          }),
        });
        if (!mail.ok) throw new Error(`Email service returned ${mail.status}`);
      } catch (err) {
        user.passwordResetTokenHash = undefined;
        user.passwordResetExpiresAt = undefined;
        await user.save();
        console.error("Password reset email delivery failed:", err.message);
      }
      res.json(generic);
    })
  );

  r.post(
    "/auth/reset-password",
    wrap(async (req, res) => {
      const token = typeof req.body.token === "string" ? req.body.token : "";
      const password = typeof req.body.password === "string" ? req.body.password : "";
      if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters.");
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      const user = await User.findOne({ passwordResetTokenHash: tokenHash, passwordResetExpiresAt: { $gt: new Date() } });
      if (!user) throw new HttpError(400, "This reset link is invalid or has expired. Request a new one.");
      user.passwordHash = await hashPassword(password);
      user.passwordResetTokenHash = undefined;
      user.passwordResetExpiresAt = undefined;
      await user.save();
      res.json({ ok: true });
    })
  );

  r.get("/auth/me", staff, (req, res) => res.json({ user: req.user.toPublic() }));

  r.post(
    "/auth/change-password",
    signedIn,
    wrap(async (req, res) => {
      const { currentPassword, newPassword } = req.body;
      if (!(await checkPassword(currentPassword || "", req.user.passwordHash))) {
        throw new HttpError(400, "Current password is wrong.");
      }
      if (typeof newPassword !== "string" || newPassword.length < 6) {
        throw new HttpError(400, "New password must be at least 6 characters.");
      }
      req.user.passwordHash = await hashPassword(newPassword);
      await req.user.save();
      res.json({ ok: true });
    })
  );

  r.post(
    "/auth/change-email",
    signedIn,
    wrap(async (req, res) => {
      const email = clean(req.body.email, 254).toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
      if (await User.exists({ email, _id: { $ne: req.user._id } })) throw new HttpError(409, "That email is already registered.");
      req.user.email = email;
      await req.user.save();
      res.json({ user: req.user.toPublic() });
    })
  );

  // ---------- Public queue ----------
  r.get(
    "/counters",
    wrap(async (req, res) => {
      const filter = req.query.all === "1" ? {} : { active: true };
      res.json(await Counter.find(filter).sort({ name: 1 }));
    })
  );

  r.get("/queue", wrap(async (req, res) => res.json(await publicQueue())));

  // Book a ticket.
  r.post(
    "/tickets",
    wrap(async (req, res) => {
      const name = clean(req.body.name);
      const studentNumber = clean(req.body.studentNumber, 30);
      if (!name) throw new HttpError(400, "Please enter your name.");
      if (!req.body.counterId) throw new HttpError(400, "Please choose a service.");
      const counter = await loadCounter(req.body.counterId);
      if (!counter.active) throw new HttpError(400, `${counter.name} is not taking tickets right now.`);

      if (studentNumber) {
        const existing = await Ticket.findOne({
          counter: counter._id,
          day: today(),
          studentNumber,
          status: { $in: ["waiting", "serving"] },
        });
        if (existing) {
          throw new HttpError(
            409,
            `Student ${studentNumber} already has ticket ${existing.code} in this queue.`
          );
        }
      }

      const { number, day } = await nextNumber(counter._id);
      const ticket = await Ticket.create({
        code: formatCode(counter.prefix, number),
        number,
        day,
        name,
        studentNumber,
        counter: counter._id,
      });
      broadcast({ counterId: String(counter._id) });
      res.status(201).json(await describeTicket(ticket));
    })
  );

  // Ticket holder checks their ticket (the id acts as their private reference).
  r.get(
    "/tickets/:id",
    wrap(async (req, res) => res.json(await describeTicket(await loadTicket(req.params.id))))
  );

  r.post(
    "/tickets/:id/cancel",
    wrap(async (req, res) => {
      const t = await Ticket.findOneAndUpdate(
        { _id: isId(req.params.id) ? req.params.id : null, status: "waiting" },
        { $set: { status: "cancelled", completedAt: new Date() } },
        { returnDocument: "after" }
      );
      if (!t) throw new HttpError(400, "Only a ticket that is still waiting can be cancelled.");
      broadcast({ counterId: String(t.counter) });
      res.json(await describeTicket(t));
    })
  );

  // ---------- Staff ----------
  // Full queue for one counter (with names) for the staff console.
  r.get(
    "/staff/counters/:id/tickets",
    staff,
    wrap(async (req, res) => {
      const counter = await loadCounter(req.params.id);
      const tickets = await Ticket.find({ counter: counter._id, day: today() }).sort({ queuedAt: 1 });
      res.json({
        counter,
        waiting: tickets.filter((t) => t.status === "waiting"),
        serving: tickets.filter((t) => t.status === "serving"),
        recent: tickets
          .filter((t) => ["done", "skipped", "cancelled"].includes(t.status))
          .sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0))
          .slice(0, 10),
      });
    })
  );

  // Finish whatever this staff member is serving at this counter, then call the next person.
  r.post(
    "/counters/:id/call-next",
    staff,
    wrap(async (req, res) => {
      const counter = await loadCounter(req.params.id);
      const desk = clean(req.body.desk, 20);
      const now = new Date();

      await Ticket.updateMany(
        { counter: counter._id, status: "serving", servedById: req.user._id },
        { $set: { status: "done", completedAt: now } }
      );

      const next = await Ticket.findOneAndUpdate(
        { counter: counter._id, day: today(), status: "waiting" },
        {
          $set: {
            status: "serving",
            calledAt: now,
            desk,
            servedBy: req.user.displayName || req.user.username,
            servedById: req.user._id,
          },
        },
        { sort: { queuedAt: 1 }, returnDocument: "after" }
      );

      broadcast({ counterId: String(counter._id) });
      if (!next) return res.json({ ticket: null, message: "Nobody is waiting." });
      io.emit("ticketCalled", {
        ticketId: String(next._id),
        code: next.code,
        counterName: counter.name,
        desk,
      });
      res.json({ ticket: await describeTicket(next) });
    })
  );

  const finish = (status) =>
    wrap(async (req, res) => {
      const t = await loadTicket(req.params.id);
      const allowed = status === "skipped" ? ["waiting", "serving"] : ["serving"];
      if (!allowed.includes(t.status)) {
        throw new HttpError(400, `Ticket ${t.code} is ${t.status}, it can't be marked ${status}.`);
      }
      t.status = status;
      t.completedAt = new Date();
      if (!t.servedBy) {
        t.servedBy = req.user.displayName || req.user.username;
        t.servedById = req.user._id;
      }
      await t.save();
      broadcast({ counterId: String(t.counter) });
      res.json(await describeTicket(t));
    });

  r.put("/tickets/:id/complete", staff, finish("done"));
  r.put("/tickets/:id/skip", staff, finish("skipped"));

  // Announce a serving ticket again (e.g. the student didn't hear it).
  r.post(
    "/tickets/:id/recall",
    staff,
    wrap(async (req, res) => {
      const t = await loadTicket(req.params.id);
      if (t.status !== "serving") throw new HttpError(400, "Only a ticket being served can be recalled.");
      await t.populate("counter");
      io.emit("ticketCalled", {
        ticketId: String(t._id),
        code: t.code,
        counterName: t.counter.name,
        desk: t.desk,
        recall: true,
      });
      res.json({ ok: true });
    })
  );

  // Put a skipped ticket back at the front of the line.
  r.post(
    "/tickets/:id/requeue",
    staff,
    wrap(async (req, res) => {
      const t = await loadTicket(req.params.id);
      if (t.status !== "skipped") throw new HttpError(400, "Only a skipped ticket can be put back.");
      if (t.day !== today()) throw new HttpError(400, "That ticket is from a previous day.");
      const first = await Ticket.findOne({ counter: t.counter, day: t.day, status: "waiting" }).sort({
        queuedAt: 1,
      });
      t.status = "waiting";
      t.completedAt = undefined;
      t.calledAt = undefined;
      t.desk = "";
      t.servedBy = "";
      t.servedById = undefined;
      t.queuedAt = first ? new Date(first.queuedAt.getTime() - 1000) : new Date();
      await t.save();
      broadcast({ counterId: String(t.counter) });
      res.json(await describeTicket(t));
    })
  );

  // ---------- Admin ----------
  r.get(
    "/stats",
    admin,
    wrap(async (req, res) => {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(req.query.day || "") ? req.query.day : today();
      res.json(await dayStats(day));
    })
  );

  r.post(
    "/counters",
    admin,
    wrap(async (req, res) => {
      const name = clean(req.body.name, 60);
      const prefix = clean(req.body.prefix, 3).toUpperCase();
      if (!name || !/^[A-Z0-9]{1,3}$/.test(prefix)) {
        throw new HttpError(400, "A counter needs a name and a 1–3 letter prefix.");
      }
      if (await Counter.findOne({ prefix })) throw new HttpError(409, `Prefix ${prefix} is already used.`);
      const c = await Counter.create({ name, prefix, description: clean(req.body.description, 200) });
      broadcast();
      res.status(201).json(c);
    })
  );

  r.put(
    "/counters/:id",
    admin,
    wrap(async (req, res) => {
      const c = await loadCounter(req.params.id);
      if (req.body.name !== undefined) c.name = clean(req.body.name, 60) || c.name;
      if (req.body.description !== undefined) c.description = clean(req.body.description, 200);
      if (req.body.active !== undefined) c.active = !!req.body.active;
      if (req.body.prefix !== undefined) {
        const prefix = clean(req.body.prefix, 3).toUpperCase();
        if (!/^[A-Z0-9]{1,3}$/.test(prefix)) throw new HttpError(400, "Prefix must be 1–3 letters/digits.");
        const clash = await Counter.findOne({ prefix, _id: { $ne: c._id } });
        if (clash) throw new HttpError(409, `Prefix ${prefix} is already used.`);
        c.prefix = prefix;
      }
      await c.save();
      broadcast();
      res.json(c);
    })
  );

  r.delete(
    "/counters/:id",
    admin,
    wrap(async (req, res) => {
      const c = await loadCounter(req.params.id);
      if (await Ticket.exists({ counter: c._id })) {
        throw new HttpError(409, "This counter has ticket history. Deactivate it instead of deleting.");
      }
      await c.deleteOne();
      broadcast();
      res.json({ ok: true });
    })
  );

  r.get(
    "/users",
    admin,
    wrap(async (req, res) =>
      res.json((await User.find({ role: { $in: ["staff", "admin"] } }).sort({ username: 1 })).map((u) => u.toPublic()))
    )
  );

  r.post(
    "/users",
    admin,
    wrap(async (req, res) => {
      const username = clean(req.body.username, 40).toLowerCase();
      const email = clean(req.body.email, 254).toLowerCase();
      const password = typeof req.body.password === "string" ? req.body.password : "";
      const role = req.body.role === "admin" ? "admin" : "staff";
      if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
        throw new HttpError(400, "Username must be 3+ characters: letters, numbers, . _ -");
      }
      if (password.length < 6) throw new HttpError(400, "Password must be at least 6 characters.");
      if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
      if (await User.findOne({ $or: [{ username }, ...(email ? [{ email }] : [])] })) throw new HttpError(409, "That username or email is already registered.");
      const u = await User.create({
        username,
        email: email || undefined,
        displayName: clean(req.body.displayName, 60),
        passwordHash: await hashPassword(password),
        role,
      });
      res.status(201).json(u.toPublic());
    })
  );

  r.put(
    "/users/:id",
    admin,
    wrap(async (req, res) => {
      if (!isId(req.params.id)) throw new HttpError(404, "User not found.");
      const u = await User.findById(req.params.id);
      if (!u) throw new HttpError(404, "User not found.");
      if (req.body.displayName !== undefined) u.displayName = clean(req.body.displayName, 60);
      if (req.body.email !== undefined) {
        const email = clean(req.body.email, 254).toLowerCase();
        if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
        if (email && await User.exists({ email, _id: { $ne: u._id } })) throw new HttpError(409, "That email is already registered.");
        u.email = email || undefined;
      }
      if (req.body.role !== undefined) {
        const role = req.body.role === "admin" ? "admin" : "staff";
        if (String(u._id) === String(req.user._id) && role !== "admin") {
          throw new HttpError(400, "You can't remove your own admin access.");
        }
        u.role = role;
      }
      if (req.body.password) {
        if (req.body.password.length < 6) throw new HttpError(400, "Password must be at least 6 characters.");
        u.passwordHash = await hashPassword(req.body.password);
      }
      await u.save();
      res.json(u.toPublic());
    })
  );

  r.delete(
    "/users/:id",
    admin,
    wrap(async (req, res) => {
      if (String(req.params.id) === String(req.user._id)) {
        throw new HttpError(400, "You can't delete your own account.");
      }
      if (!isId(req.params.id)) throw new HttpError(404, "User not found.");
      const u = await User.findByIdAndDelete(req.params.id);
      if (!u) throw new HttpError(404, "User not found.");
      res.json({ ok: true });
    })
  );

  return r;
};

module.exports.HttpError = HttpError;
