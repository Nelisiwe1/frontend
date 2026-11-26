import { useEffect, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { api, errorMessage, storage, getSession } from "./api";
import { useLiveData, useSocketEvent } from "./socket";
import { ErrorBanner, Notice, StatusBadge, chime, formatMinutes, formatTime } from "./ui";

const TICKET_KEY = "sq_my_ticket";
const DETAILS_KEY = "sq_my_details";

export default function StudentDashboard() {
  const [ticketId, setTicketId] = useState(() => storage.get(TICKET_KEY));

  const forget = () => {
    storage.remove(TICKET_KEY);
    setTicketId(null);
  };

  const remember = (id) => {
    storage.set(TICKET_KEY, id);
    setTicketId(id);
  };

  return (
    <div className="page">
      {ticketId ? (
        <MyTicket ticketId={ticketId} onDone={forget} />
      ) : (
        <BookTicket onBooked={remember} />
      )}
    </div>
  );
}

function BookTicket({ onBooked }) {
  const saved = storage.get(DETAILS_KEY, {});
  const account = getSession()?.user;
  const [name, setName] = useState(saved.name || (account?.role === "student" ? account.displayName : "") || "");
  const [studentNumber, setStudentNumber] = useState(saved.studentNumber || "");
  const [counterId, setCounterId] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const { data: queue, error: loadError } = useLiveData(() => api.get("/queue").then((r) => r.data));

  // Pick the only service automatically when there is just one.
  useEffect(() => {
    if (queue?.length === 1 && !counterId) setCounterId(queue[0]._id);
  }, [queue, counterId]);

  const submit = async (e) => {
    e.preventDefault();
    if (!counterId) return setError("Please choose the service you need.");
    setBusy(true);
    setError(null);
    try {
      const res = await api.post("/tickets", { name, studentNumber, counterId });
      storage.set(DETAILS_KEY, { name, studentNumber });
      if (window.Notification?.permission === "default") window.Notification.requestPermission();
      onBooked(res.data._id);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <h2>Join a queue</h2>
      <p className="muted">Get a ticket, then relax — this page tells you when it's your turn.</p>
      <ErrorBanner error={error || (loadError && errorMessage(loadError))} onClose={error ? () => setError(null) : undefined} />

      <fieldset className="services">
        <legend>What do you need help with?</legend>
        {!queue && !loadError && <p className="muted">Loading services…</p>}
        {queue?.length === 0 && <Notice>No services are open right now. Please check back later.</Notice>}
        {queue?.map((c) => (
          <label key={c._id} className={`service ${counterId === c._id ? "service-selected" : ""}`}>
            <input
              type="radio"
              name="counter"
              value={c._id}
              checked={counterId === c._id}
              onChange={() => setCounterId(c._id)}
            />
            <span className="service-name">{c.name}</span>
            {c.description && <span className="service-desc">{c.description}</span>}
            <span className="service-meta">
              {c.waitingCount === 0
                ? "No wait"
                : `${c.waitingCount} waiting · about ${formatMinutes(c.estimatedWaitMinutes)}`}
            </span>
          </label>
        ))}
      </fieldset>

      <div className="row">
        <label>
          Your name
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="name" />
        </label>
        <label>
          Student number <span className="muted">(optional)</span>
          <input value={studentNumber} onChange={(e) => setStudentNumber(e.target.value)} maxLength={30} />
        </label>
      </div>

      <button className="btn btn-primary btn-block btn-lg" disabled={busy || !queue?.length}>
        {busy ? "Getting your ticket…" : "Get ticket"}
      </button>
    </form>
  );
}

function MyTicket({ ticketId, onDone }) {
  const [error, setError] = useState(null);
  const [called, setCalled] = useState(false);
  const { data: ticket, error: loadError } = useLiveData(
    () => api.get(`/tickets/${ticketId}`).then((r) => r.data),
    [ticketId],
    20000
  );

  // A ticket that no longer exists (e.g. database reset) shouldn't trap the student.
  useEffect(() => {
    if (loadError?.response?.status === 404) onDone();
  }, [loadError, onDone]);

  useSocketEvent("ticketCalled", (evt) => {
    if (evt.ticketId !== ticketId) return;
    setCalled(true);
    chime();
    if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
    try {
      if (window.Notification?.permission === "granted") {
        new window.Notification(`It's your turn: ${evt.code}`, {
          body: `Please go to ${evt.counterName}${evt.desk ? `, ${evt.desk}` : ""}.`,
        });
      }
    } catch {
      /* notifications unsupported */
    }
  });

  const cancel = async () => {
    if (!window.confirm("Leave the queue? You'll lose your place.")) return;
    try {
      await api.post(`/tickets/${ticketId}/cancel`);
      onDone();
    } catch (err) {
      setError(err);
    }
  };

  if (!ticket) {
    return (
      <div className="card">
        <ErrorBanner error={loadError} />
        {!loadError && <p className="muted">Loading your ticket…</p>}
        {loadError && (
          <button className="btn btn-ghost" onClick={onDone}>
            Book a new ticket instead
          </button>
        )}
      </div>
    );
  }

  const finished = ["done", "skipped", "cancelled"].includes(ticket.status);
  const serving = ticket.status === "serving";

  return (
    <div className={`card ticket ${serving ? "ticket-called" : ""}`}>
      <ErrorBanner error={error || loadError} onClose={error ? () => setError(null) : undefined} />
      <div className="ticket-head">
        <span className="muted">{ticket.counter?.name}</span>
        <StatusBadge status={ticket.status} />
      </div>

      <div className="ticket-code" aria-label={`Ticket ${ticket.code}`}>
        {ticket.code}
      </div>
      <div className="muted">
        {ticket.name} · booked {formatTime(ticket.createdAt)}
      </div>

      {ticket.status === "waiting" && (
        <div className="ticket-wait">
          {ticket.ahead === 0 ? (
            <p className="big">You're next!</p>
          ) : (
            <p className="big">
              {ticket.ahead} {ticket.ahead === 1 ? "person" : "people"} ahead of you
            </p>
          )}
          <p className="muted">
            Estimated wait: <strong>{ticket.ahead === 0 ? "any moment" : `about ${formatMinutes(ticket.etaMinutes)}`}</strong>
          </p>
        </div>
      )}

      {serving && (
        <div className="ticket-turn" role="status">
          <p className="big">It's your turn!</p>
          <p>
            Please go to <strong>{ticket.counter?.name}</strong>
            {ticket.desk && (
              <>
                , <strong>{ticket.desk}</strong>
              </>
            )}
            .
          </p>
          {called && <p className="muted">Called at {formatTime(ticket.calledAt)}</p>}
        </div>
      )}

      {ticket.status === "done" && <Notice tone="success">You've been helped. Thanks for using Smart Queue!</Notice>}
      {ticket.status === "skipped" && (
        <Notice tone="warning">
          You were called but weren't there, so your ticket was marked as missed. Ask staff to put you back
          in line, or get a new ticket.
        </Notice>
      )}
      {ticket.status === "cancelled" && <Notice>You left this queue.</Notice>}

      {!finished && (
        <div className="qr-container">
          <QRCodeCanvas value={`SQ:${ticket.code}:${ticket._id}`} size={140} includeMargin />
          <p className="muted small">Show this at the counter if asked.</p>
        </div>
      )}

      <div className="actions">
        {ticket.status === "waiting" && (
          <button className="btn btn-ghost" onClick={cancel}>
            Leave queue
          </button>
        )}
        {finished && (
          <button className="btn btn-primary" onClick={onDone}>
            Get another ticket
          </button>
        )}
      </div>
      {!finished && window.Notification?.permission === "default" && (
        <button className="btn btn-link small" onClick={() => window.Notification.requestPermission()}>
          Turn on notifications so you don't miss your turn
        </button>
      )}
    </div>
  );
}
