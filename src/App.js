import { useState } from "react";
import StudentDashboard from "./StudentDashboard";
import StaffDashboard from "./StaffDashboard";
import AdminPanel from "./AdminPanel";
import "./App.css";

export default function App() {
  const [role, setRole] = useState("student");

  return (
    <div className="app-container">
      <h1>Smart Queue Management System</h1>
      <div>
        {["student", "staff", "admin"].map((r) => (
          <button key={r} onClick={() => setRole(r)}>
            {r.charAt(0).toUpperCase() + r.slice(1)}
          </button>
        ))}
      </div>

      {role === "student" && <StudentDashboard />}
      {role === "staff" && <StaffDashboard />}
      {role === "admin" && <AdminPanel />}
    </div>
  );
}
