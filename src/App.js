import { useEffect, useState } from "react";
import StudentDashboard from "./StudentDashboard";
import StaffDashboard from "./StaffDashboard";
import AdminPanel from "./AdminPanel";
import DisplayBoard from "./DisplayBoard";
import { useConnected } from "./socket";
import "./App.css";

const VIEWS = {
  student: { label: "Get a ticket", Component: StudentDashboard },
  display: { label: "Now serving", Component: DisplayBoard },
  staff: { label: "Staff", Component: StaffDashboard },
  admin: { label: "Admin", Component: AdminPanel },
};

// Each screen has its own address (e.g. #/display) so it can be bookmarked or opened on a TV.
const viewFromHash = () => {
  const v = window.location.hash.replace(/^#\/?/, "");
  return VIEWS[v] ? v : "student";
};

export default function App() {
  const [view, setView] = useState(viewFromHash);
  const connected = useConnected();

  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const { Component } = VIEWS[view];

  return (
    <div className={`app ${view === "display" ? "app-display" : ""}`}>
      <header className="topbar">
        <a className="brand" href="#/student">
          <span className="brand-mark">SQ</span>
          <span>Smart Queue</span>
        </a>
        <nav className="tabs">
          {Object.entries(VIEWS).map(([id, { label }]) => (
            <a key={id} href={`#/${id}`} className={view === id ? "active" : ""}>
              {label}
            </a>
          ))}
        </nav>
        <span className={`live ${connected ? "live-on" : "live-off"}`} title={connected ? "Live updates on" : "Not connected"}>
          {connected ? "Live" : "Offline"}
        </span>
      </header>
      <main>
        <Component />
      </main>
    </div>
  );
}
