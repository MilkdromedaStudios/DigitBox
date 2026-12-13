// Browser helper for the DigitBox 3.0 platform APIs (/api/community,
// /api/studio, /api/play, /api/vip, /api/support, /api/platform-admin).
// Sends the signed-in session as a Bearer token; the server decides
// everything (roles, plans, quotas). Never import server modules here.

import { useEffect, useState } from "react";
import { CLOUD_AUTH_UPDATED_EVENT, getCloudAuthToken, loadCloudAuth } from "./account";

export class ApiError extends Error {
  constructor(message, status, code, data) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function api(path, { method = "GET", body, signal, raw = false } = {}) {
  const token = getCloudAuthToken();
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal, cache: "no-store" });
  if (raw) {
    if (!response.ok) throw new ApiError("Request failed (" + response.status + ")", response.status, "http_" + response.status);
    return response;
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error || "Something went wrong (" + response.status + ").", response.status, data.code || "", data);
  return data;
}

// The signed-in account (or null), kept in sync with sign-in/out.
export function useAccount() {
  const [state, setState] = useState({ loading: true, user: null });
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!getCloudAuthToken()) return alive && setState({ loading: false, user: null });
      const user = await loadCloudAuth().catch(() => null);
      if (alive) setState({ loading: false, user });
    };
    load();
    window.addEventListener(CLOUD_AUTH_UPDATED_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(CLOUD_AUTH_UPDATED_EVENT, load);
    };
  }, []);
  return state;
}

// Runs an API GET and tracks loading/error, re-running when `deps` change.
export function useApi(path, deps = []) {
  const [state, setState] = useState({ loading: Boolean(path), data: null, error: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return undefined;
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    api(path, { signal: controller.signal })
      .then((data) => setState({ loading: false, data, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ loading: false, data: null, error });
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(1).replace(/\.0$/, "") + " GB";
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1).replace(/\.0$/, "") + " MB";
  if (n >= 1024) return Math.round(n / 1024) + " KB";
  return n + " B";
}

export function timeAgo(time) {
  const s = Math.max(1, Math.round((Date.now() - Number(time)) / 1000));
  if (s < 60) return "just now";
  const units = [[60, "minute"], [24, "hour"], [7, "day"], [4.35, "week"], [12, "month"], [Infinity, "year"]];
  let value = s / 60;
  for (const [size, name] of units) {
    if (value < size) {
      const n = Math.floor(value);
      return n + " " + name + (n === 1 ? "" : "s") + " ago";
    }
    value /= size;
  }
  return "";
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
