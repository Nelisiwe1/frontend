import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { API_URL } from "./api";

// One shared connection for the whole app.
export const socket = io(API_URL, { autoConnect: true, reconnection: true });

// Subscribe to a socket event for the lifetime of a component.
export function useSocketEvent(event, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const fn = (...args) => ref.current(...args);
    socket.on(event, fn);
    return () => socket.off(event, fn);
  }, [event]);
}

// True while the live connection is up, so screens can say when updates are paused.
export function useConnected() {
  const [connected, setConnected] = useState(socket.connected);
  useEffect(() => {
    const on = () => setConnected(true);
    const off = () => setConnected(false);
    socket.on("connect", on);
    socket.on("disconnect", off);
    socket.on("connect_error", off);
    return () => {
      socket.off("connect", on);
      socket.off("disconnect", off);
      socket.off("connect_error", off);
    };
  }, []);
  return connected;
}

// Load data now, and again every time the queue changes (plus a slow safety poll).
export function useLiveData(load, deps = [], pollMs = 30000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  const refresh = useRef(async () => {
    try {
      setData(await loadRef.current());
      setError(null);
    } catch (e) {
      setError(e);
    }
  }).current;

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, pollMs);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useSocketEvent("queueUpdate", refresh);
  useSocketEvent("connect", refresh);

  return { data, error, refresh, setData };
}
