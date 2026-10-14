import axios from "axios";

export const API_URL = process.env.REACT_APP_API_URL || "http://localhost:4000";
const TOKEN_KEY = "sq_token";
const USER_KEY = "sq_user";

export const api = axios.create({ baseURL: API_URL, timeout: 10000 });

// --- Small, safe wrappers around localStorage (it can be blocked in private windows) ---
export const storage = {
  get(key, fallback = null) {
    try {
      const v = window.localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  },
  remove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

// --- Session ---
export const getSession = () => {
  const token = storage.get(TOKEN_KEY);
  const user = storage.get(USER_KEY);
  return token && user ? { token, user } : null;
};

const listeners = new Set();
export const onSessionChange = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const notify = () => listeners.forEach((fn) => fn(getSession()));

export const saveSession = (token, user) => {
  storage.set(TOKEN_KEY, token);
  storage.set(USER_KEY, user);
  notify();
};

export const clearSession = () => {
  storage.remove(TOKEN_KEY);
  storage.remove(USER_KEY);
  notify();
};

api.interceptors.request.use((config) => {
  const session = getSession();
  if (session) config.headers.Authorization = `Bearer ${session.token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    // An expired or revoked login sends the person back to the login form.
    if (err.response?.status === 401 && getSession() && !err.config?.url?.includes("/auth/login")) {
      clearSession();
    }
    return Promise.reject(err);
  }
);

// Turns any request failure into a sentence a person can act on.
export function errorMessage(err) {
  if (err?.response?.data?.error) return err.response.data.error;
  if (err?.code === "ECONNABORTED") return "The server took too long to respond. Please try again.";
  if (err?.request && !err.response) {
    return `Can't reach the queue server at ${API_URL}. Check that it is running.`;
  }
  return err?.message || "Something went wrong.";
}
