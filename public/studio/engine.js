/* DigitBox Engine 1.0: runs a Studio visual project's scene.json.
 *
 * Loaded by visual-engine games (<script src="/studio/engine.js">) inside the
 * sandboxed player. It reads ./scene.json, draws it on a canvas and runs the
 * game: platformer or top-down controls, solid blocks, coins, hazards,
 * patrolling enemies, a goal, lives, score, a following camera and touch
 * buttons. If /studio/bridge.js is loaded too, the best score is kept with
 * the player's DigitBox cloud save.
 *
 * Scene format (Studio's visual editor writes it):
 *   { version: 1,
 *     settings: { title, controls: "platformer" | "topdown", lives, winText },
 *     world: { width, height, background, gravity },
 *     entities: [{ id, role, x, y, w, h, color, sprite?, text?, speed?, jump?, patrol? }] }
 *   role: player | solid | coin | hazard | enemy | goal | decor | text
 */
(function () {
  "use strict";

  var ROLES = ["player", "solid", "coin", "hazard", "enemy", "goal", "decor", "text"];

  function num(value, fallback, min, max) {
    var n = Number(value);
    if (!isFinite(n)) n = fallback;
    return Math.min(max, Math.max(min, n));
  }

  function normalizeScene(raw) {
    raw = raw && typeof raw === "object" ? raw : {};
    var world = raw.world || {};
    var settings = raw.settings || {};
    var scene = {
      settings: {
        title: String(settings.title || "DigitBox game").slice(0, 80),
        controls: settings.controls === "topdown" ? "topdown" : "platformer",
        lives: num(settings.lives, 3, 1, 99),
        winText: String(settings.winText || "You win!").slice(0, 80),
      },
      world: {
        width: num(world.width, 1600, 200, 20000),
        height: num(world.height, 600, 200, 20000),
        background: /^#[0-9a-f]{3,8}$/i.test(world.background || "") ? world.background : "#0f172a",
        gravity: num(world.gravity, 1800, 0, 6000),
      },
      entities: [],
    };
    (Array.isArray(raw.entities) ? raw.entities : []).slice(0, 2000).forEach(function (e, i) {
      if (!e || ROLES.indexOf(e.role) < 0) return;
      scene.entities.push({
        id: String(e.id || "e" + i),
        role: e.role,
        x: num(e.x, 0, -20000, 40000),
        y: num(e.y, 0, -20000, 40000),
        w: num(e.w, 32, 1, 20000),
        h: num(e.h, 32, 1, 20000),
        color: /^#[0-9a-f]{3,8}$/i.test(e.color || "") ? e.color : "#94a3b8",
        sprite: typeof e.sprite === "string" && /^[A-Za-z0-9._/ -]{1,160}$/.test(e.sprite) && e.sprite.indexOf("..") < 0 ? e.sprite : "",
        text: String(e.text || "").slice(0, 200),
        speed: num(e.speed, e.role === "enemy" ? 90 : 260, 0, 3000),
        jump: num(e.jump, 680, 0, 5000),
        patrol: num(e.patrol, 0, 0, 20000),
      });
    });
    return scene;
  }

  function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function start(scene, canvas) {
    var ctx = canvas.getContext("2d");
    var sprites = {};
    scene.entities.forEach(function (e) {
      if (e.sprite && !sprites[e.sprite]) {
        var img = new Image();
        img.src = e.sprite;
        sprites[e.sprite] = img;
      }
    });

    var keys = {};
    var state;
    var best = 0;

    function reset(full) {
      var lives = full || !state ? scene.settings.lives : state.lives;
      state = {
        entities: scene.entities.map(function (e) {
          return Object.assign({}, e, { vx: e.role === "enemy" ? e.speed : 0, vy: 0, originX: e.x, alive: true });
        }),
        score: full || !state ? 0 : state.score,
        lives: lives,
        won: false,
        over: false,
        grounded: false,
        camera: { x: 0, y: 0 },
      };
      if (!full && state) {
        // Keep collected coins collected after losing a life.
      }
    }

    function resetPlayerOnly() {
      var player = playerOf();
      var origin = scene.entities.filter(function (e) { return e.role === "player"; })[0];
      if (player && origin) {
        player.x = origin.x;
        player.y = origin.y;
        player.vx = 0;
        player.vy = 0;
      }
    }

    function playerOf() {
      for (var i = 0; i < state.entities.length; i++) if (state.entities[i].role === "player") return state.entities[i];
      return null;
    }

    reset(true);

    function resize() {
      var ratio = window.devicePixelRatio || 1;
      canvas.width = Math.floor(window.innerWidth * ratio);
      canvas.height = Math.floor(window.innerHeight * ratio);
      canvas.style.width = window.innerWidth + "px";
      canvas.style.height = window.innerHeight + "px";
    }
    window.addEventListener("resize", resize);
    resize();

    var KEYMAP = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "up", KeyW: "up", Space: "jump", ArrowDown: "down", KeyS: "down" };
    window.addEventListener("keydown", function (event) {
      if (KEYMAP[event.code]) { keys[KEYMAP[event.code]] = true; event.preventDefault(); }
      if ((event.code === "Enter" || event.code === "KeyR") && (state.won || state.over)) reset(true);
    });
    window.addEventListener("keyup", function (event) { if (KEYMAP[event.code]) keys[KEYMAP[event.code]] = false; });

    // Touch buttons for phones and tablets.
    if ("ontouchstart" in window) {
      var pad = document.createElement("div");
      pad.style.cssText = "position:fixed;left:0;right:0;bottom:16px;display:flex;justify-content:space-between;padding:0 16px;pointer-events:none;font:700 22px system-ui";
      var buttons = scene.settings.controls === "topdown" ? [["left", "◀"], ["up", "▲"], ["down", "▼"], ["right", "▶"]] : [["left", "◀"], ["right", "▶"], ["jump", "⤒"]];
      buttons.forEach(function (b) {
        var el = document.createElement("button");
        el.textContent = b[1];
        el.setAttribute("aria-label", b[0]);
        el.style.cssText = "pointer-events:auto;width:64px;height:64px;border-radius:50%;border:0;background:rgba(255,255,255,.18);color:#fff;font:inherit;touch-action:none";
        el.addEventListener("touchstart", function (e) { keys[b[0]] = true; e.preventDefault(); if (state.won || state.over) reset(true); });
        el.addEventListener("touchend", function (e) { keys[b[0]] = false; e.preventDefault(); });
        pad.appendChild(el);
      });
      document.body.appendChild(pad);
    }

    function step(dt) {
      if (state.won || state.over) return;
      var player = playerOf();
      var solids = state.entities.filter(function (e) { return e.role === "solid"; });
      if (player) {
        var speed = player.speed;
        if (scene.settings.controls === "topdown") {
          player.vx = (keys.right ? speed : 0) - (keys.left ? speed : 0);
          player.vy = (keys.down ? speed : 0) - (keys.up ? speed : 0);
        } else {
          player.vx = (keys.right ? speed : 0) - (keys.left ? speed : 0);
          player.vy += scene.world.gravity * dt;
          if ((keys.up || keys.jump) && state.grounded) { player.vy = -player.jump; state.grounded = false; }
        }
        // Move on each axis separately so blocks stop the player cleanly.
        player.x += player.vx * dt;
        solids.forEach(function (s) {
          if (!overlap(player, s)) return;
          if (player.vx > 0) player.x = s.x - player.w; else if (player.vx < 0) player.x = s.x + s.w;
        });
        player.y += player.vy * dt;
        state.grounded = false;
        solids.forEach(function (s) {
          if (!overlap(player, s)) return;
          if (player.vy > 0) { player.y = s.y - player.h; state.grounded = true; } else if (player.vy < 0) player.y = s.y + s.h;
          player.vy = 0;
        });
        player.x = Math.max(0, Math.min(scene.world.width - player.w, player.x));
        if (player.y > scene.world.height + 200) hurt();
        if (scene.settings.controls === "topdown") player.y = Math.max(0, Math.min(scene.world.height - player.h, player.y));
      }

      state.entities.forEach(function (e) {
        if (e.role === "enemy" && e.patrol > 0) {
          e.x += e.vx * dt;
          if (e.x > e.originX + e.patrol) { e.x = e.originX + e.patrol; e.vx = -Math.abs(e.speed); }
          if (e.x < e.originX) { e.x = e.originX; e.vx = Math.abs(e.speed); }
        }
        if (!player || !e.alive || !overlap(player, e)) return;
        if (e.role === "coin") { e.alive = false; state.score += 1; }
        else if (e.role === "hazard" || e.role === "enemy") hurt();
        else if (e.role === "goal") {
          var coinsLeft = state.entities.some(function (c) { return c.role === "coin" && c.alive; });
          if (!coinsLeft) win();
        }
      });

      if (player) {
        var viewW = canvas.width / (window.devicePixelRatio || 1);
        var viewH = canvas.height / (window.devicePixelRatio || 1);
        var scale = Math.min(1.5, Math.max(0.5, viewH / Math.min(scene.world.height, 720)));
        state.scale = scale;
        state.camera.x = Math.max(0, Math.min(scene.world.width - viewW / scale, player.x + player.w / 2 - viewW / scale / 2));
        state.camera.y = Math.max(0, Math.min(scene.world.height - viewH / scale, player.y + player.h / 2 - viewH / scale / 2));
      }
    }

    function hurt() {
      state.lives -= 1;
      if (state.lives <= 0) { state.over = true; return; }
      resetPlayerOnly();
    }

    function win() {
      state.won = true;
      if (state.score > best) {
        best = state.score;
        if (window.DigitBox && window.DigitBox.save) window.DigitBox.save("best", String(best)).catch(function () {});
      }
    }

    function draw() {
      var ratio = window.devicePixelRatio || 1;
      var scale = (state.scale || 1) * ratio;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(scale, 0, 0, scale, -state.camera.x * scale, -state.camera.y * scale);
      ctx.fillStyle = scene.world.background;
      ctx.fillRect(0, 0, scene.world.width, scene.world.height);
      state.entities.forEach(function (e) {
        if (!e.alive) return;
        var img = e.sprite && sprites[e.sprite];
        if (e.role === "text") {
          ctx.fillStyle = e.color;
          ctx.font = "600 " + Math.max(10, e.h) + "px system-ui, sans-serif";
          ctx.textBaseline = "top";
          ctx.fillText(e.text, e.x, e.y);
        } else if (img && img.complete && img.naturalWidth) {
          ctx.drawImage(img, e.x, e.y, e.w, e.h);
        } else if (e.role === "coin") {
          ctx.fillStyle = e.color;
          ctx.beginPath();
          ctx.ellipse(e.x + e.w / 2, e.y + e.h / 2, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = e.color;
          ctx.fillRect(e.x, e.y, e.w, e.h);
        }
      });
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = "rgba(0,0,0,.45)";
      ctx.fillRect(12, 12, 210, 34);
      ctx.fillStyle = "#fff";
      ctx.font = "600 16px system-ui, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText("★ " + state.score + "   ♥ " + state.lives + (best ? "   Best " + best : ""), 24, 29);
      if (state.won || state.over) {
        var w = canvas.width / ratio;
        var h = canvas.height / ratio;
        ctx.fillStyle = "rgba(0,0,0,.6)";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.font = "800 36px system-ui, sans-serif";
        ctx.fillText(state.won ? scene.settings.winText : "Game over", w / 2, h / 2 - 16);
        ctx.font = "500 16px system-ui, sans-serif";
        ctx.fillText("Press Enter or tap to play again", w / 2, h / 2 + 24);
        ctx.textAlign = "left";
      }
    }

    var last = performance.now();
    function frame(time) {
      var dt = Math.min(0.033, (time - last) / 1000);
      last = time;
      step(dt);
      draw();
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    canvas.addEventListener("pointerdown", function () { if (state.won || state.over) reset(true); });

    if (window.DigitBox && window.DigitBox.load) {
      window.DigitBox.load("best").then(function (value) { best = Number(value) || 0; }).catch(function () {});
    }
    document.title = scene.settings.title;
  }

  window.DigitBoxEngine = { normalizeScene: normalizeScene, start: start, version: "1.0" };

  function boot() {
    var canvas = document.getElementById("game") || document.body.appendChild(document.createElement("canvas"));
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";
    document.body.style.background = "#000";
    var inline = document.getElementById("scene");
    var source = inline ? Promise.resolve(JSON.parse(inline.textContent)) : fetch("scene.json").then(function (r) {
      if (!r.ok) throw new Error("scene.json wasn't found (" + r.status + ")");
      return r.json();
    });
    source.then(function (raw) { start(normalizeScene(raw), canvas); }).catch(function (error) {
      document.body.innerHTML = '<p style="color:#fff;font:16px system-ui;padding:24px">Couldn\'t start the game: ' + String(error.message || error).replace(/[<>&]/g, "") + "</p>";
      console.error(error);
    });
  }

  if (document.currentScript && document.currentScript.getAttribute("data-autostart") === "false") return;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
