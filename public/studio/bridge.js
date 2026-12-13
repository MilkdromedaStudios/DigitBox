/* DigitBox game bridge 1.0 (runs INSIDE the sandboxed game frame).
 *
 * Studio games run in a sandboxed frame with an opaque origin: they can't
 * read DigitBox's storage, cookies or the player's sign-in token. This script
 * gives a game a small, explicit API instead:
 *
 *   await DigitBox.save("level", "7")   // cloud save for the signed-in player
 *   await DigitBox.load("level")        // -> "7" or null
 *   DigitBox.player                      // { signedIn: true|false } only
 *
 * Calls are posted to the DigitBox page that hosts the frame. That page checks
 * every message (source frame, operation, key format, size), makes the
 * request itself and answers. Keys are 1-40 letters, numbers, "_" or "-";
 * values are strings up to 64 KB. Each game has at most 20 keys per player.
 *
 * It also forwards console errors and, when Studio asks, frame timings to the
 * Studio IDE's console and profiler panels.
 */
(function () {
  "use strict";
  if (window.DigitBox && window.DigitBox.__bridge) return;
  var parentWindow = window.parent;
  var pending = {};
  var counter = 0;
  var ready = false;
  var readyWaiters = [];
  var player = { signedIn: false };

  function post(message) {
    try { parentWindow.postMessage(message, "*"); } catch (_) { /* host gone */ }
  }

  function call(op, key, value) {
    return new Promise(function (resolve, reject) {
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(key))) return reject(new Error("DigitBox: keys are 1-40 letters, numbers, _ or -"));
      if (value !== undefined && (typeof value !== "string" || value.length > 65536)) return reject(new Error("DigitBox: values are strings up to 64 KB"));
      var id = "b" + (++counter);
      pending[id] = { resolve: resolve, reject: reject };
      setTimeout(function () {
        if (pending[id]) { delete pending[id]; reject(new Error("DigitBox: no answer from the host page")); }
      }, 15000);
      post({ type: "digitbox:bridge", id: id, op: op, key: String(key), value: value });
    });
  }

  window.addEventListener("message", function (event) {
    if (event.source !== parentWindow) return;
    var data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type === "digitbox:bridge-ready") {
      player = { signedIn: Boolean(data.signedIn) };
      ready = true;
      readyWaiters.splice(0).forEach(function (fn) { fn(player); });
      return;
    }
    if (data.type === "digitbox:perf-start") return startProfiler();
    if (data.type !== "digitbox:bridge-reply" || !pending[data.id]) return;
    var entry = pending[data.id];
    delete pending[data.id];
    if (data.ok) entry.resolve(data.value === undefined ? null : data.value);
    else entry.reject(new Error(String(data.error || "DigitBox request failed")));
  });

  window.DigitBox = {
    __bridge: true,
    version: "1.0",
    get player() { return player; },
    save: function (key, value) { return call("save", key, String(value)); },
    load: function (key) { return call("load", key); },
    remove: function (key) { return call("remove", key); },
    ready: function () { return ready ? Promise.resolve(player) : new Promise(function (r) { readyWaiters.push(r); }); },
  };

  // ---- console relay (Studio preview console) ---------------------------
  function relay(level, args) {
    var text = Array.prototype.map.call(args, function (a) {
      if (a instanceof Error) return a.stack || a.message;
      if (typeof a === "object") { try { return JSON.stringify(a); } catch (_) { return String(a); } }
      return String(a);
    }).join(" ").slice(0, 2000);
    post({ type: "digitbox:console", level: level, text: text });
  }
  ["log", "info", "warn", "error"].forEach(function (level) {
    var original = console[level];
    console[level] = function () { relay(level, arguments); return original.apply(console, arguments); };
  });
  window.addEventListener("error", function (event) {
    relay("error", [(event.message || "Error") + (event.filename ? " (" + event.filename.split("/").pop() + ":" + event.lineno + ")" : "")]);
  });
  window.addEventListener("unhandledrejection", function (event) {
    relay("error", ["Unhandled promise rejection: " + (event.reason && (event.reason.stack || event.reason.message) || event.reason)]);
  });

  // ---- profiler (Studio VIP performance panel) ---------------------------
  var profiling = false;
  function startProfiler() {
    if (profiling) return;
    profiling = true;
    var frames = [];
    var longTasks = 0;
    try {
      new PerformanceObserver(function (list) { longTasks += list.getEntries().length; }).observe({ entryTypes: ["longtask"] });
    } catch (_) { /* not supported */ }
    var last = performance.now();
    function tick(time) {
      frames.push(time - last);
      last = time;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    setInterval(function () {
      if (!frames.length) return;
      var sorted = frames.slice().sort(function (a, b) { return a - b; });
      var avg = frames.reduce(function (s, v) { return s + v; }, 0) / frames.length;
      var memory = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
      post({
        type: "digitbox:perf",
        fps: Math.round(1000 / avg),
        avgMs: Math.round(avg * 10) / 10,
        p95Ms: Math.round(sorted[Math.floor(sorted.length * 0.95)] * 10) / 10,
        worstMs: Math.round(sorted[sorted.length - 1] * 10) / 10,
        longTasks: longTasks,
        memoryMb: memory,
        nodes: document.getElementsByTagName("*").length,
      });
      frames = [];
      longTasks = 0;
    }, 1000);
  }

  post({ type: "digitbox:bridge-hello", version: "1.0" });
})();
