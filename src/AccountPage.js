import { useState } from "react";
import { api, saveSession } from "./api";
import { ErrorBanner, SessionBar, useSession } from "./ui";

export default function AccountPage() {
  const session = useSession();
  const [mode, setMode] = useState("login");
  const [role, setRole] = useState("student");
  const [form, setForm] = useState({ username: "", displayName: "", email: "", password: "", inviteCode: "" });
  const [error, setError] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [profileEmail, setProfileEmail] = useState(session?.user.email || "");
  const [profileMessage, setProfileMessage] = useState("");
  const [profileError, setProfileError] = useState(null);
  const field = (key, value) => setForm((old) => ({ ...old, [key]: value }));

  if (session) {
    const saveEmail = async (e) => {
      e.preventDefault(); setProfileError(null); setProfileMessage("");
      try {
        const res = await api.post("/auth/change-email", { email: profileEmail });
        saveSession(session.token, res.data.user);
        setProfileMessage("Recovery email updated.");
      } catch (err) { setProfileError(err); }
    };
    return <div className="page"><div className="card login"><SessionBar session={session} />
      <h2>Your account</h2><p className="muted">Signed in as {session.user.displayName} ({session.user.role}).</p>
      <form onSubmit={saveEmail}>
        <label>Recovery email<input type="email" value={profileEmail} onChange={(e) => setProfileEmail(e.target.value)} required /></label>
        <ErrorBanner error={profileError} />{profileMessage && <div className="banner banner-info">{profileMessage}</div>}
        <button className="btn btn-ghost">Update email</button>
      </form>
      {session.user.role === "staff" && <a className="btn btn-primary" href="#/staff">Open staff console</a>}
      {session.user.role === "admin" && <a className="btn btn-primary" href="#/admin">Open admin panel</a>}
    </div></div>;
  }

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null); setMessage("");
    try {
      if (mode === "forgot") {
        const res = await api.post("/auth/forgot-password", { email: form.email });
        setMessage(res.data.message);
      } else {
        const res = mode === "signup"
          ? await api.post("/auth/signup", { ...form, role })
          : await api.post("/auth/login", { username: form.username, password: form.password });
        saveSession(res.data.token, res.data.user);
        if (res.data.user.role === "admin") window.location.hash = "#/admin";
        else if (res.data.user.role === "staff") window.location.hash = "#/staff";
      }
    } catch (err) { setError(err); }
    finally { setBusy(false); }
  };

  return <div className="page"><form className="card login" onSubmit={submit}>
    <h2>{mode === "signup" ? "Create an account" : mode === "forgot" ? "Forgot password" : "Sign in"}</h2>
    <p className="muted">{mode === "forgot" ? "We'll email you a secure password reset link." : "Manage your queue work or student account."}</p>
    <ErrorBanner error={error} />{message && <div className="banner banner-info" role="status">{message}</div>}
    {mode === "signup" && <>
      <label>Account type<select value={role} onChange={(e) => setRole(e.target.value)}><option value="student">Student</option><option value="staff">Staff</option></select></label>
      <label>Your name<input value={form.displayName} onChange={(e) => field("displayName", e.target.value)} autoComplete="name" required maxLength={60} /></label>
      <label>Email<input type="email" value={form.email} onChange={(e) => field("email", e.target.value)} autoComplete="email" required maxLength={254} /></label>
    </>}
    {(mode === "signup" || mode === "login") && <label>Username<input value={form.username} onChange={(e) => field("username", e.target.value)} autoComplete="username" required minLength={3} maxLength={40} /></label>}
    {(mode === "signup" || mode === "forgot") && mode !== "forgot" && role === "staff" && <label>Staff invite code<input value={form.inviteCode} onChange={(e) => field("inviteCode", e.target.value)} autoComplete="off" required /></label>}
    {mode === "forgot" && <label>Email<input type="email" value={form.email} onChange={(e) => field("email", e.target.value)} autoComplete="email" required /></label>}
    {(mode === "signup" || mode === "login") && <label>Password<input type="password" value={form.password} onChange={(e) => field("password", e.target.value)} autoComplete={mode === "signup" ? "new-password" : "current-password"} required minLength={mode === "signup" ? 8 : undefined} /></label>}
    <button className="btn btn-primary btn-block" disabled={busy}>{busy ? "Please wait…" : mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link" : "Sign in"}</button>
    <div className="auth-links">
      {mode === "login" && <button type="button" className="btn-link" onClick={() => { setMode("forgot"); setError(null); setMessage(""); }}>Forgot password?</button>}
      {mode !== "signup" && <button type="button" className="btn-link" onClick={() => { setMode("signup"); setError(null); setMessage(""); }}>Create an account</button>}
      {mode !== "login" && <button type="button" className="btn-link" onClick={() => { setMode("login"); setError(null); setMessage(""); }}>Back to sign in</button>}
    </div>
  </form></div>;
}

export function ResetPasswordPage() {
  const token = new URLSearchParams(window.location.hash.split("?")[1] || "").get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setError(null);
    if (password !== confirm) return setError("The passwords don't match.");
    setBusy(true);
    try { await api.post("/auth/reset-password", { token, password }); setDone(true); }
    catch (err) { setError(err); }
    finally { setBusy(false); }
  };
  return <div className="page"><form className="card login" onSubmit={submit}>
    <h2>Reset password</h2><ErrorBanner error={error} />
    {done ? <><p>Your password has been changed.</p><a href="#/account">Sign in</a></> : <>
      <label>New password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} required /></label>
      <label>Confirm password<input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" minLength={8} required /></label>
      <button className="btn btn-primary btn-block" disabled={busy || !token}>{busy ? "Saving…" : "Set new password"}</button>
      {!token && <p className="muted small">This reset link is missing its token. Request a new one.</p>}
    </>}
  </form></div>;
}
