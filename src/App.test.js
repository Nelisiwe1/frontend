import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// Fake server and socket so the screens can be tested without a backend.
jest.mock("./socket", () => {
  const { useEffect, useState } = require("react");
  return {
    socket: { on: jest.fn(), off: jest.fn(), connected: true },
    useSocketEvent: () => {},
    useConnected: () => true,
    useLiveData: (load, deps = []) => {
      const [data, setData] = useState(null);
      useEffect(() => {
        Promise.resolve(load()).then(setData);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return { data, error: null, refresh: async () => setData(await load()), setData };
    },
  };
});

jest.mock("./api", () => {
  const actual = {};
  const store = {};
  const listeners = new Set();
  const api = { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() };
  return {
    ...actual,
    API_URL: "http://test",
    api,
    storage: {
      get: (k, f = null) => (k in store ? store[k] : f),
      set: (k, v) => (store[k] = v),
      remove: (k) => delete store[k],
    },
    getSession: () => store.session || null,
    saveSession: (token, user) => {
      store.session = { token, user };
      listeners.forEach((fn) => fn(store.session));
    },
    clearSession: () => {
      delete store.session;
      listeners.forEach((fn) => fn(null));
    },
    onSessionChange: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    errorMessage: (e) => e?.response?.data?.error || e?.message || String(e),
  };
});

const { api } = require("./api");
const App = require("./App").default;

const queue = [
  { _id: "c1", name: "Registration", prefix: "R", description: "", waitingCount: 2, estimatedWaitMinutes: 6, nextUp: ["R-001", "R-002"], nowServing: [] },
  { _id: "c2", name: "Finance", prefix: "F", description: "", waitingCount: 0, estimatedWaitMinutes: 0, nextUp: [], nowServing: [{ code: "F-004", desk: "Desk 1" }] },
];

beforeEach(() => {
  window.location.hash = "";
  jest.clearAllMocks();
  api.get.mockImplementation((url) => {
    if (url === "/queue") return Promise.resolve({ data: queue });
    if (url.startsWith("/tickets/")) {
      return Promise.resolve({
        data: { _id: "t1", code: "R-003", name: "Lerato", status: "waiting", ahead: 2, position: 3, etaMinutes: 6, counter: { name: "Registration" } },
      });
    }
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
});

test("student can see services and book a ticket", async () => {
  api.post.mockResolvedValue({ data: { _id: "t1" } });
  render(<App />);

  expect(await screen.findByText("Registration")).toBeInTheDocument();
  expect(screen.getByText(/2 waiting · about 6 min/)).toBeInTheDocument();

  fireEvent.click(screen.getByLabelText(/Registration/));
  fireEvent.change(screen.getByLabelText(/Your name/), { target: { value: "Lerato" } });
  fireEvent.click(screen.getByRole("button", { name: /get ticket/i }));

  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith("/tickets", { name: "Lerato", studentNumber: "", counterId: "c1" })
  );
  expect(await screen.findByText("R-003")).toBeInTheDocument();
  expect(screen.getByText(/2 people ahead of you/)).toBeInTheDocument();
});

test("display board shows who is being served", async () => {
  window.location.hash = "#/display";
  render(<App />);
  expect(await screen.findByText("F-004")).toBeInTheDocument();
  expect(screen.getByText(/R-001 · R-002/)).toBeInTheDocument();
});

test("staff screen asks for a login", () => {
  window.location.hash = "#/staff";
  render(<App />);
  expect(screen.getByText("Staff sign in")).toBeInTheDocument();
});
