import { useEffect, useState } from "react";
import axios from "axios";
import { QRCodeCanvas } from "qrcode.react";
import { io } from "socket.io-client";

const socket = io("http://localhost:4000");

export default function StudentDashboard() {
  const [ticket, setTicket] = useState(null);
  const [queue, setQueue] = useState([]);

  const fetchQueue = async () => {
    const res = await axios.get("http://localhost:4000/tickets");
    setQueue(res.data);
  };

  useEffect(() => {
    fetchQueue();
    socket.on("queueUpdate", fetchQueue);
  }, []);

  const bookTicket = async () => {
    const name = prompt("Enter your name:");
    if (!name) return;
    const res = await axios.post("http://localhost:4000/tickets", { name });
    setTicket(res.data);
  };

  return (
    <div className="dashboard">
      <h2>🎟 Student Dashboard</h2>
      {!ticket ? (
        <button onClick={bookTicket}>Book Ticket</button>
      ) : (
        <div className="qr-container">
          <p>Your Ticket ID: {ticket._id.slice(-4)}</p>
          <QRCodeCanvas value={ticket._id} />
        </div>
      )}
      <h3>Queue Status</h3>
      {queue.map((t) => (
        <div key={t._id} className="list-item">
          <span>{t.name}</span>
          <span>{t.status === "done" ? "✅" : "⏳"}</span>
        </div>
      ))}
    </div>
  );
}
