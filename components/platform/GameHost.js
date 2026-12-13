// Hosts an untrusted Studio game: a sandboxed frame (no allow-same-origin,
// so the game gets an opaque origin and can't read DigitBox's storage,
// cookies or sign-in token) plus the host side of the DigitBox bridge.
//
// The bridge is deliberately narrow. The host only answers messages that
//   * come from this exact frame (event.source === frame.contentWindow),
//   * have type "digitbox:bridge" and op save | load | remove,
//   * carry a key of 1-40 [A-Za-z0-9_-] and (save) a string up to 64 KB.
// It then calls the cloud-save API itself, with the player's token, for
// this game only, and answers with { ok, value } or { ok: false, error }.
// Without a game slug (Studio preview) saves are kept in memory only.

import { useEffect, useRef } from "react";
import { api, getTokenSafe } from "./bridgeApi";

export const GAME_SANDBOX = "allow-scripts allow-pointer-lock allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads";

const KEY = /^[A-Za-z0-9_-]{1,40}$/;

export default function GameHost({ src, slug, title, onConsole, onPerf, profile = false, className = "", frameRef: externalRef }) {
  const ownRef = useRef(null);
  const frameRef = externalRef || ownRef;
  const memory = useRef(new Map());

  useEffect(() => {
    memory.current = new Map();
    const reply = (message) => {
      try { frameRef.current?.contentWindow?.postMessage(message, "*"); } catch (_) { /* frame gone */ }
    };
    const onMessage = async (event) => {
      const frame = frameRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === "digitbox:bridge-hello") {
        reply({ type: "digitbox:bridge-ready", signedIn: Boolean(getTokenSafe()) && Boolean(slug) });
        if (profile) reply({ type: "digitbox:perf-start" });
        return;
      }
      if (data.type === "digitbox:console") {
        if (onConsole && ["log", "info", "warn", "error"].includes(data.level)) onConsole({ level: data.level, text: String(data.text || "").slice(0, 2000), at: Date.now() });
        return;
      }
      if (data.type === "digitbox:perf") {
        if (onPerf) onPerf({ fps: Number(data.fps) || 0, avgMs: Number(data.avgMs) || 0, p95Ms: Number(data.p95Ms) || 0, worstMs: Number(data.worstMs) || 0, longTasks: Number(data.longTasks) || 0, memoryMb: data.memoryMb == null ? null : Number(data.memoryMb), nodes: Number(data.nodes) || 0 });
        return;
      }
      if (data.type !== "digitbox:bridge") return;
      const id = typeof data.id === "string" ? data.id.slice(0, 20) : "";
      const op = data.op;
      const key = String(data.key || "");
      const fail = (error) => reply({ type: "digitbox:bridge-reply", id, ok: false, error });
      if (!["save", "load", "remove"].includes(op)) return fail("Unknown operation");
      if (!KEY.test(key)) return fail("Invalid key");
      if (op === "save" && (typeof data.value !== "string" || data.value.length > 65536)) return fail("Values are strings up to 64 KB");
      if (!slug) {
        // Studio preview: keep saves in memory so testing never touches real data.
        if (op === "save") memory.current.set(key, data.value);
        if (op === "remove") memory.current.delete(key);
        return reply({ type: "digitbox:bridge-reply", id, ok: true, value: op === "load" ? memory.current.get(key) ?? null : undefined });
      }
      if (!getTokenSafe()) return fail("Sign in to DigitBox to save progress");
      try {
        const path = `/api/play/games/${encodeURIComponent(slug)}/saves/${encodeURIComponent(key)}`;
        if (op === "load") {
          const result = await api(path);
          return reply({ type: "digitbox:bridge-reply", id, ok: true, value: result.value });
        }
        if (op === "save") await api(path, { method: "PUT", body: { value: data.value } });
        else await api(path, { method: "DELETE" });
        reply({ type: "digitbox:bridge-reply", id, ok: true });
      } catch (error) {
        fail(error.message || "Save failed");
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [slug, onConsole, onPerf, profile, frameRef, src]);

  return (
    <iframe
      ref={frameRef}
      className={"pf-game-frame " + className}
      src={src}
      title={title || "Game"}
      sandbox={GAME_SANDBOX}
      allow="fullscreen; gamepad; autoplay"
      referrerPolicy="no-referrer"
      loading="eager"
    />
  );
}
