import { useEffect, useState } from "react";
import { api } from "./api";
import { useConnected, useLiveData, useSocketEvent } from "./socket";
import { chime, formatMinutes, speak, spokenCode, useNow } from "./ui";

// Big "Now serving" screen for a TV or monitor in the waiting area.
export default function DisplayBoard() {
  const { data: queue } = useLiveData(() => api.get("/queue").then((r) => r.data));
  const [flash, setFlash] = useState(null);
  const [sound, setSound] = useState(false);
  const connected = useConnected();
  const now = useNow(1000);

  useSocketEvent("ticketCalled", (evt) => {
    setFlash(evt);
    if (sound) {
      chime();
      setTimeout(
        () => speak(`Ticket ${spokenCode(evt.code)}, please go to ${evt.counterName}${evt.desk ? `, ${evt.desk}` : ""}.`),
        700
      );
    }
  });

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 8000);
    return () => clearTimeout(t);
  }, [flash]);

  return (
    <div className="board">
      <header className="board-head">
        <h1>Now serving</h1>
        <div className="board-tools">
          {!connected && <span className="badge badge-skipped">Reconnecting…</span>}
          <button className="btn btn-ghost btn-sm" onClick={() => setSound((s) => !s)}>
            {sound ? "🔊 Announcements on" : "🔇 Turn on announcements"}
          </button>
          <span className="board-clock">
            {new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        </div>
      </header>

      {flash && (
        <div className="board-flash" role="alert">
          <span className="board-flash-code">{flash.code}</span>
          <span>
            please go to <strong>{flash.counterName}</strong>
            {flash.desk && <>, {flash.desk}</>}
          </span>
        </div>
      )}

      <div className="board-grid">
        {queue?.length === 0 && <p className="board-empty">No services are open right now.</p>}
        {queue?.map((c) => (
          <section key={c._id} className="board-counter">
            <h2>{c.name}</h2>
            <div className="board-serving">
              {c.nowServing.length === 0 ? (
                <span className="board-idle">—</span>
              ) : (
                c.nowServing.map((s) => (
                  <div key={s.code} className="board-ticket">
                    <span className="board-code">{s.code}</span>
                    {s.desk && <span className="board-desk">{s.desk}</span>}
                  </div>
                ))
              )}
            </div>
            <div className="board-next">
              <span className="muted">Next:</span> {c.nextUp.length ? c.nextUp.join("  ·  ") : "nobody waiting"}
            </div>
            <div className="board-meta">
              {c.waitingCount} waiting
              {c.waitingCount > 0 && ` · about ${formatMinutes(c.estimatedWaitMinutes)}`}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
