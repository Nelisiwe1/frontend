import { useEffect, useState } from "react";
import { api, errorMessage, getSession, onSessionChange, saveSession, clearSession } from "./api";

// ---------- Session hook ----------
export function useSession() {
  const [session, setSession] = useState(getSession);
  useEffect(() => onSessionChange(setSession), []);
  return session;
}

// Re-renders every few seconds so "waited 4 min" style labels stay current.
export function useNow(intervalMs = 15000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

// ---------- Formatting ----------
export function minutesSince(date, now = Date.now()) {
  if (!date) return null;
  return Math.max(0, Math.floor((now - new Date(date).getTime()) / 60000));
}

export function formatMinutes(m) {
  if (m === null || m === undefined) return "—";
  if (m < 1) return "<1 min";
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  const rest = Math.round(m % 60);
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

export const formatTime = (date) =>
  date ? new Date(date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—";

// ---------- Announcements (chime + spoken call) ----------
let audioCtx;
export function chime() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    [880, 1320].forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.frequency.value = freq;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      const start = audioCtx.currentTime + i * 0.25;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  } catch {
    /* audio not available */
  }
}

export function speak(text) {
  try {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  } catch {
    /* speech not available */
  }
}

// Spell the code out so "R-007" is read as "R 0 0 7".
export const spokenCode = (code) => code.replace(/-/g, " ").split("").join(" ").replace(/\s+/g, " ");

// ---------- Small components ----------
export function ErrorBanner({ error, onClose }) {
  if (!error) return null;
  return (
    <div className="banner banner-error" role="alert">
      <span>{typeof error === "string" ? error : errorMessage(error)}</span>
      {onClose && (
        <button className="banner-close" onClick={onClose} aria-label="Dismiss">
          ×
        </button>
      )}
    </div>
  );
}

export function Notice({ children, tone = "info" }) {
  return <div className={`banner banner-${tone}`}>{children}</div>;
}

const STATUS_LABELS = {
  waiting: "Waiting",
  serving: "Being served",
  done: "Completed",
  skipped: "Missed",
  cancelled: "Cancelled",
};

export function StatusBadge({ status }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABELS[status] || status}</span>;
}

export function Stat({ label, value, hint }) {
  return (
    <div className="stat">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export function LoginForm({ title, subtitle }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.post("/auth/login", { username, password });
      saveSession(res.data.token, res.data.user);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form className="card login" onSubmit={submit}>
      <h2>{title}</h2>
      {subtitle && <p className="muted">{subtitle}</p>}
      <ErrorBanner error={error} />
      <label>
        Username
        <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required autoFocus />
      </label>
      <label>
        Password
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </label>
      <button className="btn btn-primary btn-block" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
      <div className="auth-links">
        <a href="#/account">Create account</a>
        <a href="#/account">Forgot password?</a>
      </div>
    </form>
  );
}

export function SessionBar({ session }) {
  return (
    <div className="session-bar">
      <span>
        Signed in as <strong>{session.user.displayName}</strong>
        <span className="muted"> · {session.user.role}</span>
      </span>
      <button className="btn btn-ghost btn-sm" onClick={clearSession}>
        Sign out
      </button>
    </div>
  );
}
