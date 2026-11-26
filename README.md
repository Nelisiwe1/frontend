# Smart Queue Management System

A live queue system for student services. Students take a ticket on their phone and are told when it's
their turn; staff call people up from a console; a "Now serving" screen shows calls in the waiting area;
admins see the day's analytics and manage counters and staff accounts.

## What's inside

| Folder | What it is |
| --- | --- |
| `src/` | React app (the four screens below) |
| `server/` | Node.js API: Express + Socket.IO + MongoDB |

### Screens

Each screen has its own address, so you can bookmark it or open it on a TV.

- **Get a ticket** (`/#/student`) — choose a service, enter your name (and optionally a student number), get
  a ticket like `R-007` with a QR code. The page shows how many people are ahead, an estimated wait, and
  alerts you (sound, vibration, browser notification) when you're called. You can leave the queue.
- **Now serving** (`/#/display`) — big-screen board with every counter's current tickets and who's next.
  Flashes each new call; turn on announcements to chime and read the ticket out loud.
- **Staff** (`/#/staff`) — sign in, pick your counter and desk, then **Call next**. Mark the person
  *Complete*, *Call again* or *No-show*, remove someone from the line, or put a missed ticket back at the front.
- **Admin** (`/#/admin`) — analytics for any day (tickets issued and served, average and longest wait,
  average service time, tickets per hour, per counter and per staff member), plus managing service
  counters, staff accounts and your own password.

### How the queue works

- Each service counter has its own queue and prefix (Registration → `R-001`, Finance → `F-001`, …).
  Numbers restart at 1 every day.
- Ticket states: **waiting → being served → completed**, or **missed** (no-show) / **cancelled** (student left).
- *Call next* finishes whoever that staff member is serving and calls the next person in line.
  Several staff can serve the same counter from different desks.
- A student number can only hold one active ticket per queue.
- Wait estimates use the counter's average service time today (3 minutes until there's data).
- The public screens only show ticket codes; names are only visible to signed-in staff and to the
  student who owns the ticket.

## Running it

You need **Node.js 18+** and **MongoDB** (installed locally, or a free MongoDB Atlas cluster).

### 1. Start the server

```bash
cd server
npm install
cp .env.example .env      # then edit .env (see below)
npm start
```

On the first start it creates an admin account and three starter counters (Registration, Finance,
Student Support). The default login is **admin / admin123** unless you set `ADMIN_PASSWORD` in `.env` —
sign in and change it under *Admin → My account*.

Students can create an account from the Account tab. Staff self-registration requires the private
`STAFF_SIGNUP_CODE` set by an administrator. Password reset emails use Resend; configure `RESEND_API_KEY`,
`EMAIL_FROM`, and `APP_URL` in `server/.env`. Set `ADMIN_EMAIL` when initializing the admin account,
and add recovery emails to staff accounts created in the admin panel.

Settings in `server/.env`:

| Setting | Meaning |
| --- | --- |
| `MONGO_URI` | MongoDB connection string |
| `JWT_SECRET` | Long random string used to sign logins — **change this** |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | First admin account (only used if no admin exists) |
| `ADMIN_EMAIL` | Recovery email for the first admin account |
| `STAFF_SIGNUP_CODE` | Private code required for staff self-registration |
| `RESEND_API_KEY`, `EMAIL_FROM` | Resend email delivery credentials and sender |
| `APP_URL` | Frontend origin used to build password reset links |
| `CLIENT_ORIGIN` | Address of the React app, e.g. `http://localhost:3000` (comma-separate several) |
| `DEFAULT_SERVICE_MINUTES` | Wait estimate per person before the counter has data |
| `TZ` | Time zone for the daily number reset, e.g. `Africa/Johannesburg` |
| `PORT` | Server port (default 4000) |

### 2. Start the app

In the project root:

```bash
npm install
npm start
```

It opens on http://localhost:3000 and talks to the server at http://localhost:4000. To use a different
server address, set `REACT_APP_API_URL` (for example in a `.env` file in the project root) before
`npm start` / `npm run build`.

**Using phones on the same Wi-Fi:** start the app, then on the phone open `http://<your-computer's-IP>:3000`.
Set `REACT_APP_API_URL=http://<your-computer's-IP>:4000` and add that app address to `CLIENT_ORIGIN`.

### Tests

```bash
npm test                 # React app
cd server && npm test    # API — needs MongoDB running; uses the smartqueue_test database
```

Point the API tests at another database with `MONGO_TEST_URI`.

## API reference

Public: `GET /counters`, `GET /queue`, `POST /tickets`, `GET /tickets/:id`, `POST /tickets/:id/cancel`,
`POST /auth/login`.

Staff (Bearer token): `GET /staff/counters/:id/tickets`, `POST /counters/:id/call-next`,
`PUT /tickets/:id/complete`, `PUT /tickets/:id/skip`, `POST /tickets/:id/recall`,
`POST /tickets/:id/requeue`, `GET /auth/me`, `POST /auth/change-password`.

Admin: `GET /stats?day=YYYY-MM-DD`, `POST/PUT/DELETE /counters/:id`, `GET/POST/PUT/DELETE /users/:id`.

Socket.IO events: `queueUpdate` (something changed — refetch) and `ticketCalled`
(`{ ticketId, code, counterName, desk }`).
