const { Counter, Ticket } = require("./models");

// Local calendar day (server time zone; set TZ to control it, e.g. TZ=Africa/Johannesburg).
function today(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const defaultServiceMinutes = () => Number(process.env.DEFAULT_SERVICE_MINUTES) || 3;

// Atomically take the next ticket number for a counter, restarting at 1 each day.
async function nextNumber(counterId) {
  const day = today();
  for (let attempt = 0; attempt < 5; attempt++) {
    const bumped = await Counter.findOneAndUpdate(
      { _id: counterId, seqDate: day },
      { $inc: { seq: 1 } },
      { returnDocument: "after" }
    );
    if (bumped) return { counter: bumped, number: bumped.seq, day };
    const reset = await Counter.findOneAndUpdate(
      { _id: counterId, seqDate: { $ne: day } },
      { $set: { seqDate: day, seq: 1 } },
      { returnDocument: "after" }
    );
    if (reset) return { counter: reset, number: 1, day };
  }
  throw new Error("Could not allocate a ticket number, please try again.");
}

const formatCode = (prefix, number) => `${prefix}-${String(number).padStart(3, "0")}`;

// Average minutes a ticket spends being served at this counter today (recent tickets only).
async function averageServiceMinutes(counterId) {
  const recent = await Ticket.find({
    counter: counterId,
    day: today(),
    status: "done",
    calledAt: { $ne: null },
    completedAt: { $ne: null },
  })
    .sort({ completedAt: -1 })
    .limit(20);
  if (!recent.length) return defaultServiceMinutes();
  const total = recent.reduce((sum, t) => sum + (t.completedAt - t.calledAt), 0);
  return Math.max(0.5, total / recent.length / 60000);
}

// Public view of a ticket, including its place in line and an estimated wait.
async function describeTicket(ticket) {
  await ticket.populate("counter");
  const out = {
    _id: ticket._id,
    code: ticket.code,
    name: ticket.name,
    studentNumber: ticket.studentNumber,
    status: ticket.status,
    desk: ticket.desk,
    createdAt: ticket.createdAt,
    calledAt: ticket.calledAt,
    completedAt: ticket.completedAt,
    counter: ticket.counter && {
      _id: ticket.counter._id,
      name: ticket.counter.name,
      prefix: ticket.counter.prefix,
    },
    ahead: null,
    position: null,
    etaMinutes: null,
  };
  if (ticket.status === "waiting") {
    const ahead = await Ticket.countDocuments({
      counter: ticket.counter._id,
      day: ticket.day,
      status: "waiting",
      queuedAt: { $lt: ticket.queuedAt },
    });
    const avg = await averageServiceMinutes(ticket.counter._id);
    out.ahead = ahead;
    out.position = ahead + 1;
    out.etaMinutes = Math.round(ahead * avg);
  }
  return out;
}

// Snapshot for public screens: codes only (no names), per active counter.
async function publicQueue() {
  const counters = await Counter.find({ active: true }).sort({ name: 1 });
  const day = today();
  const tickets = await Ticket.find({ day, status: { $in: ["waiting", "serving"] } }).sort({
    queuedAt: 1,
  });
  return Promise.all(
    counters.map(async (c) => {
      const mine = tickets.filter((t) => String(t.counter) === String(c._id));
      const waiting = mine.filter((t) => t.status === "waiting");
      const avg = await averageServiceMinutes(c._id);
      return {
        _id: c._id,
        name: c.name,
        prefix: c.prefix,
        description: c.description,
        waitingCount: waiting.length,
        estimatedWaitMinutes: Math.round(waiting.length * avg),
        nextUp: waiting.slice(0, 5).map((t) => t.code),
        nowServing: mine
          .filter((t) => t.status === "serving")
          .sort((a, b) => b.calledAt - a.calledAt)
          .map((t) => ({ code: t.code, desk: t.desk, calledAt: t.calledAt })),
      };
    })
  );
}

module.exports = { today, nextNumber, formatCode, describeTicket, publicQueue, averageServiceMinutes };
