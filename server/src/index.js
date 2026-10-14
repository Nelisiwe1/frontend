require("dotenv").config();
const mongoose = require("mongoose");
const { createServer } = require("./app");
const { seed } = require("./seed");

const PORT = Number(process.env.PORT) || 4000;
const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/smartqueue";

async function main() {
  if (!process.env.JWT_SECRET) {
    console.warn("JWT_SECRET is not set — using an insecure development secret.");
  }
  await mongoose.connect(MONGO_URI);
  console.log(`Connected to MongoDB at ${MONGO_URI.replace(/\/\/[^@]*@/, "//***@")}`);
  await seed();
  const { server } = createServer();
  server.listen(PORT, () => console.log(`Smart Queue server running on http://localhost:${PORT}`));
}

main().catch((err) => {
  console.error("Failed to start:", err.message);
  process.exit(1);
});
