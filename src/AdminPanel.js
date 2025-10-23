import { useEffect, useState } from "react";
import axios from "axios";
import { io } from "socket.io-client";

const socket = io("http://localhost:4000");

export default function AdminPanel() {
  const [tickets, setTickets] = useState([]);

  const fetchTickets = async () => {
    const res = await axios.get("http://localhost:4000/tickets");
    setTickets(res.data);
  };

  useEffect(() => {
    fetchTickets();
    socket.on("queueUpdate", fetchTickets);
  }, []);

  const total = tickets.length;
  const completed = tickets.filter((t) => t.status === "done").length;
  const active = total - completed;

  return (
    <div className="dashboard">
      <h2>📊 Admin Analytics</h2>
      <p>Total Tickets: {total}</p>
      <p>Completed: {completed}</p>
      <p>Active: {active}</p>
    </div>
  );
}
