const { Counter, Ticket } = require("./models");
const { today } = require("./queue");

const minutes = (ms) => Math.round((ms / 60000) * 10) / 10;
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function summarise(tickets) {
  const by = (s) => tickets.filter((t) => t.status === s).length;
  const waits = tickets.filter((t) => t.calledAt).map((t) => t.calledAt - t.createdAt);
  const services = tickets
    .filter((t) => t.status === "done" && t.calledAt && t.completedAt)
    .map((t) => t.completedAt - t.calledAt);
  const a = avg(waits);
  const s = avg(services);
  return {
    total: tickets.length,
    waiting: by("waiting"),
    serving: by("serving"),
    done: by("done"),
    skipped: by("skipped"),
    cancelled: by("cancelled"),
    avgWaitMinutes: a === null ? null : minutes(a),
    longestWaitMinutes: waits.length ? minutes(Math.max(...waits)) : null,
    avgServiceMinutes: s === null ? null : minutes(s),
  };
}

// Stats for a single day: overall, per counter, per hour and per staff member.
async function dayStats(day = today()) {
  const [tickets, counters] = await Promise.all([Ticket.find({ day }), Counter.find()]);

  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, issued: 0, served: 0 }));
  for (const t of tickets) {
    hourly[new Date(t.createdAt).getHours()].issued++;
    if (t.status === "done" && t.completedAt) hourly[new Date(t.completedAt).getHours()].served++;
  }

  const staff = {};
  for (const t of tickets) {
    if (t.status !== "done" || !t.servedBy) continue;
    staff[t.servedBy] = staff[t.servedBy] || { name: t.servedBy, served: 0, times: [] };
    staff[t.servedBy].served++;
    if (t.calledAt && t.completedAt) staff[t.servedBy].times.push(t.completedAt - t.calledAt);
  }

  return {
    day,
    overall: summarise(tickets),
    counters: counters
      .map((c) => ({
        _id: c._id,
        name: c.name,
        prefix: c.prefix,
        active: c.active,
        ...summarise(tickets.filter((t) => String(t.counter) === String(c._id))),
      }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
    hourly,
    staff: Object.values(staff)
      .map(({ name, served, times }) => ({
        name,
        served,
        avgServiceMinutes: times.length ? minutes(avg(times)) : null,
      }))
      .sort((a, b) => b.served - a.served),
  };
}

module.exports = { dayStats };
