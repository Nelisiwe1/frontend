const http = require("http");
const express = require("express");
const cors = require("cors");
const { Server } = require("socket.io");
const buildRoutes = require("./routes");

function allowedOrigins() {
  const raw = process.env.CLIENT_ORIGIN || "http://localhost:3000";
  return raw === "*" ? "*" : raw.split(",").map((s) => s.trim());
}

// Builds the HTTP server, Express app and Socket.IO hub without starting to listen.
function createServer() {
  const app = express();
  const server = http.createServer(app);
  const origin = allowedOrigins();
  const io = new Server(server, { cors: { origin } });

  app.use(cors({ origin }));
  app.use(express.json({ limit: "50kb" }));
  app.use((req, res, next) => {
    if (!req.body || typeof req.body !== "object") req.body = {};
    next();
  });
  app.use(buildRoutes(io));

  app.use((req, res) => res.status(404).json({ error: "Not found." }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON." });
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? "Something went wrong on the server." : err.message });
  });

  return { app, server, io };
}

module.exports = { createServer };
