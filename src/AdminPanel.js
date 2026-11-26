import { useState } from "react";
import { api } from "./api";
import { useLiveData } from "./socket";
import { ErrorBanner, LoginForm, Notice, SessionBar, Stat, formatMinutes, useSession } from "./ui";

const localDay = (d = new Date()) => {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export default function AdminPanel() {
  const session = useSession();
  const [tab, setTab] = useState("overview");

  if (!session) {
    return (
      <div className="page">
        <LoginForm title="Admin sign in" subtitle="Analytics, service counters and staff accounts." />
      </div>
    );
  }
  if (session.user.role !== "admin") {
    return (
      <div className="page">
        <SessionBar session={session} />
        <Notice tone="warning">This area is for administrators. Sign in with an admin account to continue.</Notice>
      </div>
    );
  }

  const tabs = [
    ["overview", "Analytics"],
    ["counters", "Service counters"],
    ["users", "Staff accounts"],
    ["account", "My account"],
  ];

  return (
    <div className="page page-wide">
      <SessionBar session={session} />
      <nav className="subtabs">
        {tabs.map(([id, label]) => (
          <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === "overview" && <Analytics />}
      {tab === "counters" && <Counters />}
      {tab === "users" && <Users me={session.user} />}
      {tab === "account" && <MyAccount />}
    </div>
  );
}

// ---------------- Analytics ----------------
function Analytics() {
  const [day, setDay] = useState(localDay());
  const { data: stats, error } = useLiveData(() => api.get("/stats", { params: { day } }).then((r) => r.data), [day]);

  if (!stats) return <div className="card">{error ? <ErrorBanner error={error} /> : <p className="muted">Loading…</p>}</div>;

  const o = stats.overall;
  const hours = stats.hourly.filter((h) => h.issued || h.served);
  const first = hours.length ? Math.min(...hours.map((h) => h.hour)) : 8;
  const last = hours.length ? Math.max(...hours.map((h) => h.hour)) : 16;
  const shown = stats.hourly.slice(Math.min(first, 8), Math.max(last, 16) + 1);
  const peak = Math.max(1, ...shown.map((h) => Math.max(h.issued, h.served)));
  const busiest = hours.length ? hours.reduce((a, b) => (b.issued > a.issued ? b : a)) : null;
  const pct = o.total ? Math.round((o.done / o.total) * 100) : 0;

  return (
    <>
      <ErrorBanner error={error} />
      <div className="card toolbar">
        <label>
          Day
          <input type="date" value={day} max={localDay()} onChange={(e) => e.target.value && setDay(e.target.value)} />
        </label>
        {day !== localDay() && (
          <button className="btn btn-ghost btn-sm" onClick={() => setDay(localDay())}>
            Back to today
          </button>
        )}
      </div>

      <div className="stats">
        <Stat label="Tickets issued" value={o.total} />
        <Stat label="Served" value={o.done} hint={o.total ? `${pct}% of tickets` : null} />
        <Stat label="Waiting now" value={o.waiting} hint={o.serving ? `${o.serving} being served` : null} />
        <Stat label="Average wait" value={formatMinutes(o.avgWaitMinutes)} hint={o.longestWaitMinutes !== null ? `longest ${formatMinutes(o.longestWaitMinutes)}` : null} />
        <Stat label="Average service time" value={formatMinutes(o.avgServiceMinutes)} />
        <Stat label="Missed / left" value={`${o.skipped} / ${o.cancelled}`} />
      </div>

      <section className="card">
        <h2>Tickets by hour</h2>
        {busiest && (
          <p className="muted">
            Busiest hour: {String(busiest.hour).padStart(2, "0")}:00 with {busiest.issued} tickets issued.
          </p>
        )}
        <div className="legend">
          <span className="swatch swatch-issued" /> Issued <span className="swatch swatch-served" /> Served
        </div>
        <div className="bars" role="img" aria-label="Tickets issued and served per hour">
          {shown.map((h) => (
            <div key={h.hour} className="bar-group" title={`${h.hour}:00 — ${h.issued} issued, ${h.served} served`}>
              <div className="bar-pair">
                <div className="bar bar-issued" style={{ height: `${(h.issued / peak) * 100}%` }}>
                  {h.issued > 0 && <span>{h.issued}</span>}
                </div>
                <div className="bar bar-served" style={{ height: `${(h.served / peak) * 100}%` }}>
                  {h.served > 0 && <span>{h.served}</span>}
                </div>
              </div>
              <div className="bar-label">{String(h.hour).padStart(2, "0")}</div>
            </div>
          ))}
        </div>
      </section>

      <div className="two-col">
        <section className="card">
          <h2>By service counter</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Counter</th>
                <th className="num">Issued</th>
                <th className="num">Served</th>
                <th className="num">Waiting</th>
                <th className="num">Avg wait</th>
                <th className="num">Avg service</th>
              </tr>
            </thead>
            <tbody>
              {stats.counters.map((c) => (
                <tr key={c._id}>
                  <td>
                    {c.name} <span className="muted">({c.prefix})</span>
                    {!c.active && <span className="muted small"> · closed</span>}
                  </td>
                  <td className="num">{c.total}</td>
                  <td className="num">{c.done}</td>
                  <td className="num">{c.waiting}</td>
                  <td className="num">{formatMinutes(c.avgWaitMinutes)}</td>
                  <td className="num">{formatMinutes(c.avgServiceMinutes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2>By staff member</h2>
          {stats.staff.length === 0 ? (
            <p className="muted">No tickets completed on this day.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Staff</th>
                  <th className="num">Served</th>
                  <th className="num">Avg service</th>
                </tr>
              </thead>
              <tbody>
                {stats.staff.map((s) => (
                  <tr key={s.name}>
                    <td>{s.name}</td>
                    <td className="num">{s.served}</td>
                    <td className="num">{formatMinutes(s.avgServiceMinutes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </>
  );
}

// ---------------- Counters ----------------
function Counters() {
  const { data: counters, error: loadError, refresh } = useLiveData(() =>
    api.get("/counters", { params: { all: 1 } }).then((r) => r.data)
  );
  const [form, setForm] = useState({ name: "", prefix: "", description: "" });
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState(null);

  const run = async (fn) => {
    setError(null);
    try {
      await fn();
      await refresh();
      return true;
    } catch (err) {
      setError(err);
      return false;
    }
  };

  const add = async (e) => {
    e.preventDefault();
    if (await run(() => api.post("/counters", form))) setForm({ name: "", prefix: "", description: "" });
  };

  const save = async (e) => {
    e.preventDefault();
    const { _id, name, prefix, description } = editing;
    if (await run(() => api.put(`/counters/${_id}`, { name, prefix, description }))) setEditing(null);
  };

  const remove = (c) =>
    window.confirm(`Delete ${c.name}? This can't be undone.`) && run(() => api.delete(`/counters/${c._id}`));

  return (
    <>
      <ErrorBanner error={error || loadError} onClose={error ? () => setError(null) : undefined} />
      <section className="card">
        <h2>Service counters</h2>
        <p className="muted">
          Each counter has its own queue. Ticket codes use the prefix (e.g. F-012) and restart at 1 every day.
          Close a counter to stop new bookings without losing its history.
        </p>
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Prefix</th>
              <th>Description</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {counters?.map((c) =>
              editing?._id === c._id ? (
                <tr key={c._id}>
                  <td colSpan={5}>
                    <form className="inline-form" onSubmit={save}>
                      <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} required />
                      <input
                        className="input-short"
                        value={editing.prefix}
                        onChange={(e) => setEditing({ ...editing, prefix: e.target.value.toUpperCase() })}
                        maxLength={3}
                        required
                      />
                      <input
                        value={editing.description}
                        onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                        placeholder="Description"
                      />
                      <button className="btn btn-primary btn-sm">Save</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
                        Cancel
                      </button>
                    </form>
                  </td>
                </tr>
              ) : (
                <tr key={c._id}>
                  <td>{c.name}</td>
                  <td>
                    <span className="code">{c.prefix}</span>
                  </td>
                  <td className="muted">{c.description}</td>
                  <td>
                    <span className={`badge ${c.active ? "badge-done" : "badge-cancelled"}`}>{c.active ? "Open" : "Closed"}</span>
                  </td>
                  <td className="row-actions">
                    <button className="btn btn-ghost btn-sm" onClick={() => setEditing({ ...c })}>
                      Edit
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={() => run(() => api.put(`/counters/${c._id}`, { active: !c.active }))}>
                      {c.active ? "Close" : "Open"}
                    </button>
                    <button className="btn btn-ghost btn-sm btn-danger" onClick={() => remove(c)}>
                      Delete
                    </button>
                  </td>
                </tr>
              )
            )}
          </tbody>
        </table>
      </section>

      <form className="card" onSubmit={add}>
        <h2>Add a counter</h2>
        <div className="row">
          <label>
            Name
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Library" required />
          </label>
          <label className="label-short">
            Prefix
            <input
              value={form.prefix}
              onChange={(e) => setForm({ ...form, prefix: e.target.value.toUpperCase() })}
              placeholder="L"
              maxLength={3}
              required
            />
          </label>
          <label>
            Description <span className="muted">(optional)</span>
            <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
        </div>
        <button className="btn btn-primary">Add counter</button>
      </form>
    </>
  );
}

// ---------------- Users ----------------
function Users({ me }) {
  const { data: users, error: loadError, refresh } = useLiveData(() => api.get("/users").then((r) => r.data));
  const [form, setForm] = useState({ username: "", displayName: "", email: "", password: "", role: "staff" });
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  const run = async (fn, ok) => {
    setError(null);
    setMessage(null);
    try {
      await fn();
      if (ok) setMessage(ok);
      await refresh();
      return true;
    } catch (err) {
      setError(err);
      return false;
    }
  };

  const add = async (e) => {
    e.preventDefault();
    if (await run(() => api.post("/users", form), `Account "${form.username}" created.`)) {
      setForm({ username: "", displayName: "", email: "", password: "", role: "staff" });
    }
  };

  const resetPassword = (u) => {
    const pw = window.prompt(`New password for ${u.displayName} (at least 6 characters):`);
    if (pw) run(() => api.put(`/users/${u._id}`, { password: pw }), `Password for ${u.displayName} changed.`);
  };

  return (
    <>
      <ErrorBanner error={error || loadError} onClose={error ? () => setError(null) : undefined} />
      {message && <Notice tone="success">{message}</Notice>}
      <section className="card">
        <h2>Staff accounts</h2>
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Username</th>
              <th>Role</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users?.map((u) => (
              <tr key={u._id}>
                <td>
                  {u.displayName}
                  {u._id === me._id && <span className="muted small"> (you)</span>}
                </td>
                <td className="muted">{u.username}</td>
                <td>
                  <select
                    value={u.role}
                    disabled={u._id === me._id}
                    onChange={(e) => run(() => api.put(`/users/${u._id}`, { role: e.target.value }))}
                  >
                    <option value="staff">Staff</option>
                    <option value="admin">Admin</option>
                  </select>
                </td>
                <td className="row-actions">
                  <button className="btn btn-ghost btn-sm" onClick={() => resetPassword(u)}>
                    Reset password
                  </button>
                  {u._id !== me._id && (
                    <button
                      className="btn btn-ghost btn-sm btn-danger"
                      onClick={() =>
                        window.confirm(`Delete ${u.displayName}'s account?`) &&
                        run(() => api.delete(`/users/${u._id}`), `${u.displayName}'s account deleted.`)
                      }
                    >
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <form className="card" onSubmit={add}>
        <h2>Add an account</h2>
        <div className="row">
          <label>
            Full name
            <input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} required />
          </label>
          <label>
            Username
            <input
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })}
              pattern="[a-z0-9._\-]{3,40}"
              title="3+ characters: letters, numbers, . _ -"
              autoComplete="off"
              required
            />
          </label>
        </div>
        <div className="row">
          <label>
            Temporary password
            <input
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              minLength={6}
              autoComplete="new-password"
              required
            />
          </label>
          <label>
            Email for password recovery
            <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <label>
            Role
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="staff">Staff — serves queues</option>
              <option value="admin">Admin — full access</option>
            </select>
          </label>
        </div>
        <button className="btn btn-primary">Create account</button>
      </form>
    </>
  );
}

// ---------------- Own account ----------------
function MyAccount() {
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (form.newPassword !== form.confirm) return setError("The new passwords don't match.");
    try {
      await api.post("/auth/change-password", form);
      setDone(true);
      setForm({ currentPassword: "", newPassword: "", confirm: "" });
    } catch (err) {
      setError(err);
    }
  };

  return (
    <form className="card narrow" onSubmit={submit}>
      <h2>Change my password</h2>
      <ErrorBanner error={error} />
      {done && <Notice tone="success">Password changed.</Notice>}
      {["currentPassword", "newPassword", "confirm"].map((k) => (
        <label key={k}>
          {{ currentPassword: "Current password", newPassword: "New password", confirm: "Confirm new password" }[k]}
          <input
            type="password"
            value={form[k]}
            onChange={(e) => setForm({ ...form, [k]: e.target.value })}
            minLength={k === "currentPassword" ? undefined : 6}
            autoComplete={k === "currentPassword" ? "current-password" : "new-password"}
            required
          />
        </label>
      ))}
      <button className="btn btn-primary">Change password</button>
    </form>
  );
}
