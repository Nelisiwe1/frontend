import { useState } from "react";
import { api, storage } from "./api";
import { useLiveData } from "./socket";
import {
  ErrorBanner,
  LoginForm,
  Notice,
  SessionBar,
  StatusBadge,
  formatMinutes,
  formatTime,
  minutesSince,
  useNow,
  useSession,
} from "./ui";

const PREFS_KEY = "sq_staff_prefs";

export default function StaffDashboard() {
  const session = useSession();
  if (!session) {
    return (
      <div className="page">
        <LoginForm title="Staff sign in" subtitle="Sign in to serve students at a counter." />
      </div>
    );
  }
  return (
    <div className="page page-wide">
      <SessionBar session={session} />
      <StaffConsole user={session.user} />
    </div>
  );
}

function StaffConsole({ user }) {
  const prefs = storage.get(PREFS_KEY, {});
  const [counterId, setCounterIdState] = useState(prefs.counterId || "");
  const [desk, setDeskState] = useState(prefs.desk || "");
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const now = useNow();

  const savePrefs = (next) => storage.set(PREFS_KEY, { counterId, desk, ...next });
  const setCounterId = (v) => {
    setCounterIdState(v);
    savePrefs({ counterId: v });
  };
  const setDesk = (v) => {
    setDeskState(v);
    savePrefs({ desk: v });
  };

  const { data: counters } = useLiveData(() => api.get("/counters").then((r) => r.data));
  const { data: board, refresh } = useLiveData(
    () => (counterId ? api.get(`/staff/counters/${counterId}/tickets`).then((r) => r.data) : null),
    [counterId]
  );

  const run = async (fn, okMessage) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fn();
      if (okMessage) setMessage(typeof okMessage === "function" ? okMessage(res) : okMessage);
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const callNext = () =>
    run(
      () => api.post(`/counters/${counterId}/call-next`, { desk }),
      (res) => (res.data.ticket ? null : "Nobody is waiting right now.")
    );
  const act = (ticket, action, label) =>
    run(() => (action === "complete" || action === "skip" ? api.put : api.post)(`/tickets/${ticket._id}/${action}`), label);

  const selectedCounter = counters?.find((c) => c._id === counterId);
  const mine = board?.serving.filter((t) => t.servedById === user._id) || [];
  const others = board?.serving.filter((t) => t.servedById !== user._id) || [];

  return (
    <>
      <div className="card toolbar">
        <label>
          Counter
          <select value={counterId} onChange={(e) => setCounterId(e.target.value)}>
            <option value="">Choose a counter…</option>
            {counters?.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name} ({c.prefix})
              </option>
            ))}
          </select>
        </label>
        <label>
          Your desk / window
          <input value={desk} onChange={(e) => setDesk(e.target.value)} placeholder="e.g. Desk 2" maxLength={20} />
        </label>
      </div>

      <ErrorBanner error={error} onClose={() => setError(null)} />
      {message && <Notice>{message}</Notice>}

      {!counterId && <Notice>Choose the counter you're working at to see its queue.</Notice>}
      {counterId && counters && !selectedCounter && (
        <Notice tone="warning">That counter is no longer open. Please choose another.</Notice>
      )}

      {board && (
        <div className="staff-grid">
          <section className="card now-serving">
            <h2>Now serving</h2>
            {mine.length === 0 && <p className="muted">You're not serving anyone. Call the next person when ready.</p>}
            {mine.map((t) => (
              <div key={t._id} className="serving-ticket">
                <div className="serving-code">{t.code}</div>
                <div>
                  <div className="serving-name">{t.name}</div>
                  {t.studentNumber && <div className="muted">Student no. {t.studentNumber}</div>}
                  <div className="muted small">
                    Called {formatTime(t.calledAt)} · with you {formatMinutes(minutesSince(t.calledAt, now))}
                  </div>
                </div>
                <div className="serving-actions">
                  <button className="btn btn-success" disabled={busy} onClick={() => act(t, "complete", `${t.code} completed.`)}>
                    Complete
                  </button>
                  <button className="btn btn-ghost" disabled={busy} onClick={() => act(t, "recall", `Called ${t.code} again.`)}>
                    Call again
                  </button>
                  <button
                    className="btn btn-ghost"
                    disabled={busy}
                    onClick={() => act(t, "skip", `${t.code} marked as a no-show.`)}
                  >
                    No-show
                  </button>
                </div>
              </div>
            ))}
            <button
              className="btn btn-primary btn-lg btn-block"
              disabled={busy || !selectedCounter}
              onClick={callNext}
            >
              {mine.length ? "Complete & call next" : "Call next"}
              {board.waiting.length > 0 && ` (${board.waiting.length} waiting)`}
            </button>
            {others.length > 0 && (
              <p className="muted small">
                Also being served here: {others.map((t) => `${t.code} by ${t.servedBy}${t.desk ? ` at ${t.desk}` : ""}`).join(", ")}
              </p>
            )}
          </section>

          <section className="card">
            <h2>
              Waiting <span className="count">{board.waiting.length}</span>
            </h2>
            {board.waiting.length === 0 && <p className="muted">The queue is empty.</p>}
            <ol className="ticket-list">
              {board.waiting.map((t) => (
                <li key={t._id}>
                  <span className="code">{t.code}</span>
                  <span className="grow">
                    {t.name}
                    {t.studentNumber && <span className="muted small"> · {t.studentNumber}</span>}
                  </span>
                  <span className="muted small">waiting {formatMinutes(minutesSince(t.queuedAt || t.createdAt, now))}</span>
                  <button
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => act(t, "skip", `${t.code} removed from the queue.`)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ol>
          </section>

          <section className="card">
            <h2>Recently finished</h2>
            {board.recent.length === 0 && <p className="muted">Nothing yet today.</p>}
            <ul className="ticket-list">
              {board.recent.map((t) => (
                <li key={t._id}>
                  <span className="code">{t.code}</span>
                  <span className="grow">{t.name}</span>
                  <StatusBadge status={t.status} />
                  {t.status === "skipped" && (
                    <button
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => act(t, "requeue", `${t.code} is back at the front of the line.`)}
                    >
                      Put back in line
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </>
  );
}
