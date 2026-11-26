const { Counter, User } = require("./models");
const { hashPassword } = require("./auth");

const DEFAULT_COUNTERS = [
  { name: "Registration", prefix: "R", description: "Enrolment, admissions and student cards" },
  { name: "Finance", prefix: "F", description: "Fees, payments and statements" },
  { name: "Student Support", prefix: "S", description: "Counselling, bursaries and general queries" },
];

// First run only: create an admin account and some starter service counters.
async function seed() {
  if (!(await User.exists({ role: "admin" }))) {
    const username = (process.env.ADMIN_USERNAME || "admin").toLowerCase();
    const password = process.env.ADMIN_PASSWORD || "admin123";
    await User.create({
      username,
      email: process.env.ADMIN_EMAIL || undefined,
      displayName: "Administrator",
      passwordHash: await hashPassword(password),
      role: "admin",
    });
    console.log(`Created admin account "${username}".`);
    if (!process.env.ADMIN_PASSWORD) {
      console.warn('  Using the default password "admin123" — log in and change it.');
    }
  }
  if (!(await Counter.exists({}))) {
    await Counter.insertMany(DEFAULT_COUNTERS);
    console.log(`Created ${DEFAULT_COUNTERS.length} starter service counters.`);
  }
}

module.exports = { seed };
