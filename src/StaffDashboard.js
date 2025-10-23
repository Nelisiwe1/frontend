import { useEffect, useState } from "react";
import axios from "axios";
import { io } from "socket.io-client";

const socket = io("http://localhost:4000");

export default function StaffDashboard() {
  const [tickets, setTickets] = useState([]);

  const fetchTickets = async () => {
    const res = await axios.get("http://localhost:4000/tickets");
    setTickets(res.data.filter((t) => t.status === "waiting"));
  };

  const completeTicket = async (id) => {
    await axios.put(`http://localhost:4000/tickets/${id}/complete`);
  };

  useEffect(() => {
    fetchTickets();
    socket.on("queueUpdate", fetchTickets);
  }, []);

  return (
    <div className="dashboard">
      <h2>👩‍💼 Staff Dashboard</h2>
      {tickets.map((t) => (
        <div key={t._id} className="list-item">
          <span>{t.name}</span>
          <button onClick={() => completeTicket(t._id)}>Call Next</button>
        </div>
      ))}
    </div>
  );
}
