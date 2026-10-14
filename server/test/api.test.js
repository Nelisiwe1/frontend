// Runs against a real MongoDB (or compatible) server.
// Set MONGO_TEST_URI to point elsewhere; the test database is wiped before and after.
const mongoose = require("mongoose");
const request = require("supertest");
const { createServer } = require("../src/app");
const { seed } = require("../src/seed");
const { Ticket, Counter } = require("../src/models");

const URI = process.env.MONGO_TEST_URI || "mongodb://127.0.0.1:27017/smartqueue_test";
let app, io, adminToken, staffToken, counters;

const auth = (token) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  process.env.ADMIN_PASSWORD = "secret-admin";
  await mongoose.connect(URI);
  await mongoose.connection.dropDatabase();
  await seed();
  ({ app, io } = createServer());
  io.emit = jest.fn();
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  io.close();
});

describe("auth", () => {
  test("rejects a wrong password", async () => {
    const res = await request(app).post("/auth/login").send({ username: "admin", password: "nope" });
    expect(res.status).toBe(401);
  });

  test("admin logs in and creates a staff account", async () => {
    const res = await request(app).post("/auth/login").send({ username: "ADMIN", password: "secret-admin" });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe("admin");
    adminToken = res.body.token;

    const created = await request(app)
      .post("/users")
      .set(auth(adminToken))
      .send({ username: "thandi", displayName: "Thandi", password: "staffpw1", role: "staff" });
    expect(created.status).toBe(201);

    const login = await request(app).post("/auth/login").send({ username: "thandi", password: "staffpw1" });
    staffToken = login.body.token;
    expect(staffToken).toBeTruthy();
  });

  test("staff can't reach admin routes and students can't reach staff routes", async () => {
    expect((await request(app).get("/stats").set(auth(staffToken))).status).toBe(403);
    expect((await request(app).get("/users")).status).toBe(401);
    const c = (await request(app).get("/counters")).body[0];
    expect((await request(app).post(`/counters/${c._id}/call-next`)).status).toBe(401);
  });
});

describe("queue flow", () => {
  let reg, t1, t2, t3;

  test("seeded counters are listed", async () => {
    counters = (await request(app).get("/counters")).body;
    expect(counters.map((c) => c.prefix).sort()).toEqual(["F", "R", "S"]);
    reg = counters.find((c) => c.prefix === "R");
  });

  test("booking validates input", async () => {
    expect((await request(app).post("/tickets").send({ counterId: reg._id })).status).toBe(400);
    expect((await request(app).post("/tickets").send({ name: "A" })).status).toBe(400);
    expect((await request(app).post("/tickets").send({ name: "A", counterId: "bad" })).status).toBe(404);
  });

  test("tickets get sequential codes and positions", async () => {
    t1 = (await request(app).post("/tickets").send({ name: "Lerato", studentNumber: "2001", counterId: reg._id })).body;
    t2 = (await request(app).post("/tickets").send({ name: "Sipho", counterId: reg._id })).body;
    t3 = (await request(app).post("/tickets").send({ name: "Ayanda", counterId: reg._id })).body;
    expect([t1.code, t2.code, t3.code]).toEqual(["R-001", "R-002", "R-003"]);
    expect(t1.position).toBe(1);
    expect(t3.position).toBe(3);
    expect(t3.etaMinutes).toBe(6); // 2 ahead × default 3 minutes
    expect(io.emit).toHaveBeenCalledWith("queueUpdate", expect.anything());
  });

  test("the same student number can't hold two tickets in one queue", async () => {
    const res = await request(app).post("/tickets").send({ name: "Lerato", studentNumber: "2001", counterId: reg._id });
    expect(res.status).toBe(409);
  });

  test("public queue shows codes but not names", async () => {
    const q = (await request(app).get("/queue")).body;
    const r = q.find((c) => c.prefix === "R");
    expect(r.waitingCount).toBe(3);
    expect(r.nextUp).toEqual(["R-001", "R-002", "R-003"]);
    expect(JSON.stringify(q)).not.toContain("Lerato");
  });

  test("call next serves the first in line and announces it", async () => {
    const res = await request(app).post(`/counters/${reg._id}/call-next`).set(auth(staffToken)).send({ desk: "Desk 2" });
    expect(res.body.ticket.code).toBe("R-001");
    expect(res.body.ticket.status).toBe("serving");
    expect(io.emit).toHaveBeenCalledWith("ticketCalled", expect.objectContaining({ code: "R-001", desk: "Desk 2" }));
    const mine = (await request(app).get(`/tickets/${t2._id}`)).body;
    expect(mine.position).toBe(1);
  });

  test("calling next again finishes the current ticket", async () => {
    const res = await request(app).post(`/counters/${reg._id}/call-next`).set(auth(staffToken)).send({ desk: "Desk 2" });
    expect(res.body.ticket.code).toBe("R-002");
    expect((await request(app).get(`/tickets/${t1._id}`)).body.status).toBe("done");
  });

  test("skip, then requeue puts the ticket at the front", async () => {
    expect((await request(app).put(`/tickets/${t2._id}/skip`).set(auth(staffToken))).body.status).toBe("skipped");
    const back = (await request(app).post(`/tickets/${t2._id}/requeue`).set(auth(staffToken))).body;
    expect(back.status).toBe("waiting");
    expect(back.position).toBe(1);
    const next = await request(app).post(`/counters/${reg._id}/call-next`).set(auth(staffToken)).send({});
    expect(next.body.ticket.code).toBe("R-002");
  });

  test("complete, recall rules and cancel", async () => {
    expect((await request(app).post(`/tickets/${t2._id}/recall`).set(auth(staffToken))).status).toBe(200);
    expect((await request(app).put(`/tickets/${t2._id}/complete`).set(auth(staffToken))).body.status).toBe("done");
    expect((await request(app).put(`/tickets/${t2._id}/complete`).set(auth(staffToken))).status).toBe(400);
    expect((await request(app).post(`/tickets/${t3._id}/cancel`)).body.status).toBe("cancelled");
    expect((await request(app).post(`/tickets/${t3._id}/cancel`)).status).toBe(400);
  });

  test("call next with an empty queue says nobody is waiting", async () => {
    const res = await request(app).post(`/counters/${reg._id}/call-next`).set(auth(staffToken)).send({});
    expect(res.body.ticket).toBeNull();
  });

  test("staff console lists today's tickets with names", async () => {
    const res = await request(app).get(`/staff/counters/${reg._id}/tickets`).set(auth(staffToken));
    expect(res.body.waiting).toHaveLength(0);
    expect(res.body.recent.map((t) => t.name)).toEqual(expect.arrayContaining(["Lerato", "Sipho", "Ayanda"]));
  });

  test("numbers restart on a new day", async () => {
    await Counter.updateOne({ _id: reg._id }, { seqDate: "2000-01-01" });
    const t = (await request(app).post("/tickets").send({ name: "New day", counterId: reg._id })).body;
    expect(t.code).toBe("R-001");
    await Ticket.deleteOne({ _id: t._id });
  });
});

describe("admin", () => {
  test("stats summarise the day", async () => {
    const res = await request(app).get("/stats").set(auth(adminToken));
    expect(res.status).toBe(200);
    expect(res.body.overall).toMatchObject({ total: 3, done: 2, cancelled: 1, waiting: 0 });
    expect(res.body.overall.avgWaitMinutes).not.toBeNull();
    expect(res.body.hourly).toHaveLength(24);
    expect(res.body.staff[0]).toMatchObject({ name: "Thandi", served: 2 });
    expect(res.body.counters.find((c) => c.prefix === "R").total).toBe(3);
  });

  test("manage counters", async () => {
    const created = await request(app).post("/counters").set(auth(adminToken)).send({ name: "Library", prefix: "l" });
    expect(created.status).toBe(201);
    expect(created.body.prefix).toBe("L");
    expect((await request(app).post("/counters").set(auth(adminToken)).send({ name: "X", prefix: "L" })).status).toBe(409);

    const off = await request(app).put(`/counters/${created.body._id}`).set(auth(adminToken)).send({ active: false });
    expect(off.body.active).toBe(false);
    expect((await request(app).post("/tickets").send({ name: "A", counterId: created.body._id })).status).toBe(400);
    expect((await request(app).get("/counters")).body.some((c) => c.prefix === "L")).toBe(false);

    const reg = counters.find((c) => c.prefix === "R");
    expect((await request(app).delete(`/counters/${reg._id}`).set(auth(adminToken))).status).toBe(409);
    expect((await request(app).delete(`/counters/${created.body._id}`).set(auth(adminToken))).status).toBe(200);
  });

  test("admin can't delete or demote themself; deleted staff lose access", async () => {
    const me = (await request(app).get("/auth/me").set(auth(adminToken))).body.user;
    expect((await request(app).delete(`/users/${me._id}`).set(auth(adminToken))).status).toBe(400);
    expect((await request(app).put(`/users/${me._id}`).set(auth(adminToken)).send({ role: "staff" })).status).toBe(400);

    const users = (await request(app).get("/users").set(auth(adminToken))).body;
    const thandi = users.find((u) => u.username === "thandi");
    expect((await request(app).delete(`/users/${thandi._id}`).set(auth(adminToken))).status).toBe(200);
    expect((await request(app).get("/auth/me").set(auth(staffToken))).status).toBe(401);
  });
});
