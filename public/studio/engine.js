/* DigitBox Engine 1.1: runs a Studio visual project's scene.json.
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
 *     settings: { title, controls: "platformer" | "topdown", lives, winText,
 *                 style?: "classic" | "polished", lighting?: 0..0.95, intro? },
 *     world: { width, height, background, gravity },
 *     entities: [{ id, role, x, y, w, h, color, sprite?, text?, speed?, jump?,
 *                  patrol?, axis?: "x" | "y", chase?, glow? }] }
 *   role: player | solid | coin | hazard | enemy | goal | decor | text
 *
 * style "classic" (the default) is the original flat look, so games that
 * were published before 1.1 look and play exactly as they did. "polished"
 * adds shaded art, lighting, particles, a title card, a timer, a minimap
 * (top-down) and tighter platformer controls.
 */
(function () {
  "use strict";

  var ROLES = ["player", "solid", "coin", "hazard", "enemy", "goal", "decor", "text"];
  var LAYER = { decor: 0, hazard: 1, solid: 2, goal: 3, coin: 4, enemy: 5, player: 6, text: 7 };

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
        style: settings.style === "polished" ? "polished" : "classic",
        lighting: num(settings.lighting, 0, 0, 0.95),
        intro: String(settings.intro || "").slice(0, 160),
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
        axis: e.axis === "y" ? "y" : "x",
        chase: num(e.chase, 0, 0, 2000),
        glow: num(e.glow, 0, 0, 1000),
      });
    });
    return scene;
  }

  function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  // ---- Colour helpers -------------------------------------------------------
  function rgb(hex) {
    var h = String(hex).replace("#", "");
    if (h.length === 3 || h.length === 4) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
  }
  // amount > 0 mixes towards white, < 0 towards black.
  function shade(hex, amount, alpha) {
    var c = rgb(hex);
    var t = amount < 0 ? 0 : 255;
    var p = Math.abs(amount);
    var r = Math.round(c[0] + (t - c[0]) * p);
    var g = Math.round(c[1] + (t - c[1]) * p);
    var b = Math.round(c[2] + (t - c[2]) * p);
    return alpha == null ? "rgb(" + r + "," + g + "," + b + ")" : "rgba(" + r + "," + g + "," + b + "," + alpha + ")";
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function heart(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.3);
    ctx.bezierCurveTo(x, y, x - s * 0.5, y, x - s * 0.5, y + s * 0.3);
    ctx.bezierCurveTo(x - s * 0.5, y + s * 0.6, x, y + s * 0.8, x, y + s);
    ctx.bezierCurveTo(x, y + s * 0.8, x + s * 0.5, y + s * 0.6, x + s * 0.5, y + s * 0.3);
    ctx.bezierCurveTo(x + s * 0.5, y, x, y, x, y + s * 0.3);
    ctx.closePath();
  }

  function formatTime(t) {
    var m = Math.floor(t / 60);
    var s = t - m * 60;
    return m + ":" + (s < 10 ? "0" : "") + s.toFixed(1);
  }

  function start(scene, canvas) {
    var ctx = canvas.getContext("2d");
    var polished = scene.settings.style === "polished";
    var topdown = scene.settings.controls === "topdown";
    var sprites = {};
    scene.entities.forEach(function (e) {
      if (e.sprite && !sprites[e.sprite]) {
        var img = new Image();
        img.src = e.sprite;
        sprites[e.sprite] = img;
      }
    });

    var keys = {};
    var jumpQueued = false;
    var state;
    var best = 0;
    var bestTime = 0;
    var totalCoins = scene.entities.filter(function (e) { return e.role === "coin"; }).length;
    var lightCanvas = null;
    var floorPattern = null;

    function reset(full) {
      var lives = full || !state ? scene.settings.lives : state.lives;
      var wasStarted = state && state.started;
      state = {
        entities: scene.entities.map(function (e) {
          var enemy = e.role === "enemy";
          return Object.assign({}, e, {
            vx: enemy && e.axis !== "y" ? e.speed : 0,
            vy: enemy && e.axis === "y" ? e.speed : 0,
            originX: e.x,
            originY: e.y,
            alive: true,
            faceX: 1,
            faceY: 0,
          });
        }),
        score: full || !state ? 0 : state.score,
        lives: lives,
        won: false,
        over: false,
        grounded: false,
        camera: { x: 0, y: 0 },
        cameraReady: false,
        // The polished style opens on a title card; a replay skips it.
        started: !polished || !!wasStarted,
        time: 0,
        clock: 0,
        invuln: 0,
        shake: 0,
        flash: 0,
        squash: 0,
        coyote: 0,
        buffer: 0,
        particles: [],
        toast: null,
        dustTimer: 0,
        newBest: false,
      };
      state.drawList = state.entities.slice().sort(function (a, b) { return LAYER[a.role] - LAYER[b.role]; });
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

    function begin() {
      if (!state.started) { state.started = true; return true; }
      return false;
    }

    var KEYMAP = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "up", KeyW: "up", Space: "jump", ArrowDown: "down", KeyS: "down" };
    window.addEventListener("keydown", function (event) {
      if (KEYMAP[event.code]) {
        keys[KEYMAP[event.code]] = true;
        event.preventDefault();
        if (!event.repeat && (KEYMAP[event.code] === "up" || KEYMAP[event.code] === "jump")) jumpQueued = true;
      }
      if (!state.started && !event.metaKey && !event.ctrlKey && !event.altKey) { begin(); jumpQueued = false; return; }
      if ((event.code === "Enter" || event.code === "KeyR") && (state.won || state.over)) reset(true);
    });
    window.addEventListener("keyup", function (event) { if (KEYMAP[event.code]) keys[KEYMAP[event.code]] = false; });
    window.addEventListener("blur", function () { keys = {}; });

    // Touch buttons for phones and tablets.
    if ("ontouchstart" in window) {
      var pad = document.createElement("div");
      pad.style.cssText = "position:fixed;left:0;right:0;bottom:16px;display:flex;justify-content:space-between;padding:0 16px;pointer-events:none;font:700 22px system-ui";
      var buttons = topdown ? [["left", "◀"], ["up", "▲"], ["down", "▼"], ["right", "▶"]] : [["left", "◀"], ["right", "▶"], ["jump", "⤒"]];
      buttons.forEach(function (b) {
        var el = document.createElement("button");
        el.textContent = b[1];
        el.setAttribute("aria-label", b[0]);
        el.style.cssText = "pointer-events:auto;width:64px;height:64px;border-radius:50%;border:0;background:rgba(255,255,255,.18);color:#fff;font:inherit;touch-action:none" +
          (polished ? ";backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:0 6px 20px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.25)" : "");
        el.addEventListener("touchstart", function (e) {
          e.preventDefault();
          if (begin()) return;
          keys[b[0]] = true;
          if (b[0] === "jump" || b[0] === "up") jumpQueued = true;
          if (state.won || state.over) reset(true);
        });
        el.addEventListener("touchend", function (e) { keys[b[0]] = false; e.preventDefault(); });
        pad.appendChild(el);
      });
      document.body.appendChild(pad);
    }

    // ---- Effects (polished style) -------------------------------------------
    function burst(x, y, color, count, speed, life, gravity) {
      if (!polished) return;
      for (var i = 0; i < count; i++) {
        var a = Math.random() * Math.PI * 2;
        var v = speed * (0.35 + Math.random() * 0.65);
        state.particles.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: life * (0.6 + Math.random() * 0.4), max: life, color: color, size: 2 + Math.random() * 3, g: gravity || 0 });
      }
      if (state.particles.length > 600) state.particles.splice(0, state.particles.length - 600);
    }

    function toast(text) {
      if (polished) state.toast = { text: text, t: 0 };
    }

    // ---- Simulation ---------------------------------------------------------
    function moveSolid(e, dx, dy, solids) {
      e.x += dx;
      solids.forEach(function (s) {
        if (!overlap(e, s)) return;
        if (dx > 0) e.x = s.x - e.w; else if (dx < 0) e.x = s.x + s.w;
      });
      e.y += dy;
      solids.forEach(function (s) {
        if (!overlap(e, s)) return;
        if (dy > 0) e.y = s.y - e.h; else if (dy < 0) e.y = s.y + s.h;
      });
    }

    function moveEnemy(e, player, solids, dt) {
      var beforeX = e.x;
      var beforeY = e.y;
      if (topdown && e.chase > 0 && player) {
        var dx = player.x + player.w / 2 - (e.x + e.w / 2);
        var dy = player.y + player.h / 2 - (e.y + e.h / 2);
        var d = Math.hypot(dx, dy) || 1;
        if (d < e.chase && state.invuln <= 0) {
          if (!e.chasing) burst(e.x + e.w / 2, e.y - 6, "#fca5a5", 6, 80, 0.4);
          e.chasing = true;
          moveSolid(e, (dx / d) * e.speed * 1.15 * dt, (dy / d) * e.speed * 1.15 * dt, solids);
          e.faceX = dx / d; e.faceY = dy / d;
          return;
        }
        if (e.chasing) {
          var hx = e.originX - e.x;
          var hy = e.originY - e.y;
          var hd = Math.hypot(hx, hy);
          if (hd > 4) {
            moveSolid(e, (hx / hd) * e.speed * dt, (hy / hd) * e.speed * dt, solids);
            e.faceX = hx / hd; e.faceY = hy / hd;
            if (Math.abs(e.x - beforeX) + Math.abs(e.y - beforeY) > 0.01) return;
          }
          e.chasing = false;
          e.x = e.originX;
          e.y = e.originY;
        }
      }
      if (e.patrol > 0) {
        if (e.axis === "y") {
          e.y += e.vy * dt;
          if (e.y > e.originY + e.patrol) { e.y = e.originY + e.patrol; e.vy = -Math.abs(e.speed); }
          if (e.y < e.originY) { e.y = e.originY; e.vy = Math.abs(e.speed); }
          e.faceX = 0; e.faceY = e.vy >= 0 ? 1 : -1;
        } else {
          e.x += e.vx * dt;
          if (e.x > e.originX + e.patrol) { e.x = e.originX + e.patrol; e.vx = -Math.abs(e.speed); }
          if (e.x < e.originX) { e.x = e.originX; e.vx = Math.abs(e.speed); }
          e.faceX = e.vx >= 0 ? 1 : -1; e.faceY = 0;
        }
      }
    }

    function updateCamera(dt) {
      var player = playerOf();
      if (!player) return;
      var viewW = canvas.width / (window.devicePixelRatio || 1);
      var viewH = canvas.height / (window.devicePixelRatio || 1);
      var scale = Math.min(1.5, Math.max(0.5, viewH / Math.min(scene.world.height, 720)));
      state.scale = scale;
      var tx = Math.max(0, Math.min(scene.world.width - viewW / scale, player.x + player.w / 2 - viewW / scale / 2));
      var ty = Math.max(0, Math.min(scene.world.height - viewH / scale, player.y + player.h / 2 - viewH / scale / 2));
      if (!polished || !state.cameraReady) {
        state.camera.x = tx;
        state.camera.y = ty;
        state.cameraReady = true;
      } else {
        var k = Math.min(1, dt * 7);
        state.camera.x += (tx - state.camera.x) * k;
        state.camera.y += (ty - state.camera.y) * k;
      }
    }

    function updateEffects(dt) {
      state.clock += dt;
      if (!polished) return;
      state.shake = Math.max(0, state.shake - dt * 30);
      state.flash = Math.max(0, state.flash - dt * 2.5);
      state.squash *= Math.pow(0.0005, dt);
      for (var i = state.particles.length - 1; i >= 0; i--) {
        var p = state.particles[i];
        p.life -= dt;
        if (p.life <= 0) { state.particles.splice(i, 1); continue; }
        p.vy += p.g * dt;
        p.vx *= Math.pow(0.15, dt);
        p.vy *= p.g ? 1 : Math.pow(0.15, dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      if (state.toast) {
        state.toast.t += dt;
        if (state.toast.t > 2.4) state.toast = null;
      }
    }

    function step(dt) {
      updateEffects(dt);
      if (!state.started || state.won || state.over) { updateCamera(dt); return; }
      state.time += dt;
      state.invuln = Math.max(0, state.invuln - dt);
      var player = playerOf();
      var solids = state.entities.filter(function (e) { return e.role === "solid"; });
      if (player) {
        var speed = player.speed;
        var wasGrounded = state.grounded;
        if (topdown) {
          player.vx = (keys.right ? speed : 0) - (keys.left ? speed : 0);
          player.vy = (keys.down ? speed : 0) - (keys.up ? speed : 0);
          if (polished && player.vx && player.vy) { player.vx *= Math.SQRT1_2; player.vy *= Math.SQRT1_2; }
        } else {
          player.vx = (keys.right ? speed : 0) - (keys.left ? speed : 0);
          player.vy += scene.world.gravity * dt;
          if (polished) {
            // Coyote time, jump buffering and a shorter hop when the button is let go early.
            state.coyote = wasGrounded ? 0.1 : Math.max(0, state.coyote - dt);
            state.buffer = jumpQueued ? 0.12 : Math.max(0, state.buffer - dt);
            if (state.buffer > 0 && state.coyote > 0) {
              player.vy = -player.jump;
              state.grounded = false;
              state.coyote = 0;
              state.buffer = 0;
              state.squash = -0.22;
              burst(player.x + player.w / 2, player.y + player.h, "rgba(255,255,255,.7)", 6, 90, 0.35);
            }
            if (!(keys.up || keys.jump) && player.vy < 0) player.vy += scene.world.gravity * dt * 1.4;
          } else if ((keys.up || keys.jump) && state.grounded) { player.vy = -player.jump; state.grounded = false; }
        }
        jumpQueued = false;
        if (player.vx) player.faceX = player.vx > 0 ? 1 : -1;
        if (topdown) player.faceY = player.vy > 0 ? 1 : player.vy < 0 ? -1 : 0;
        // Move on each axis separately so blocks stop the player cleanly.
        player.x += player.vx * dt;
        solids.forEach(function (s) {
          if (!overlap(player, s)) return;
          if (player.vx > 0) player.x = s.x - player.w; else if (player.vx < 0) player.x = s.x + s.w;
        });
        var fallSpeed = player.vy;
        player.y += player.vy * dt;
        state.grounded = false;
        solids.forEach(function (s) {
          if (!overlap(player, s)) return;
          if (player.vy > 0) { player.y = s.y - player.h; state.grounded = true; } else if (player.vy < 0) player.y = s.y + s.h;
          player.vy = 0;
        });
        player.x = Math.max(0, Math.min(scene.world.width - player.w, player.x));
        if (player.y > scene.world.height + 200) hurt(true);
        if (topdown) player.y = Math.max(0, Math.min(scene.world.height - player.h, player.y));

        if (polished) {
          if (!topdown && state.grounded && !wasGrounded && fallSpeed > 300) {
            state.squash = Math.min(0.3, fallSpeed / 3000);
            burst(player.x + player.w / 2, player.y + player.h, "rgba(255,255,255,.6)", 8, 110, 0.35);
          }
          state.dustTimer -= dt;
          if ((player.vx || (topdown && player.vy)) && (topdown || state.grounded) && state.dustTimer <= 0) {
            state.dustTimer = 0.09;
            burst(player.x + player.w / 2, player.y + player.h - 2, "rgba(255,255,255,.28)", 1, 30, 0.45);
          }
        }
      }

      for (var i = 0; i < state.entities.length; i++) {
        var e = state.entities[i];
        if (e.role === "enemy") moveEnemy(e, player, solids, dt);
        if (!player || !e.alive || !overlap(player, e)) continue;
        if (e.role === "coin") {
          e.alive = false;
          state.score += 1;
          burst(e.x + e.w / 2, e.y + e.h / 2, e.color, 18, 220, 0.6);
          var left = totalCoins - collected();
          if (left === 0 && hasGoal()) toast("The exit is open!");
          else toast((topdown ? "Crystal " : "Coin ") + collected() + " / " + totalCoins);
        } else if (e.role === "hazard" || e.role === "enemy") {
          hurt(false);
          if (state.over) return;
        } else if (e.role === "goal") {
          var coinsLeft = state.entities.some(function (c) { return c.role === "coin" && c.alive; });
          if (!coinsLeft) win();
          else if (!state.toast || state.toast.t > 1.2) {
            var n = totalCoins - collected();
            toast("Locked: collect " + n + " more " + (topdown ? "crystal" : "coin") + (n === 1 ? "" : "s"));
          }
        }
      }

      updateCamera(dt);
    }

    function collected() {
      var n = 0;
      for (var i = 0; i < state.entities.length; i++) if (state.entities[i].role === "coin" && !state.entities[i].alive) n++;
      return n;
    }

    function hasGoal() {
      return state.entities.some(function (e) { return e.role === "goal"; });
    }

    function hurt(fell) {
      if (polished && !fell && state.invuln > 0) return;
      var player = playerOf();
      if (player) burst(player.x + player.w / 2, player.y + player.h / 2, "#f87171", 22, 240, 0.7);
      state.lives -= 1;
      state.shake = 14;
      state.flash = 1;
      if (state.lives <= 0) { state.over = true; return; }
      state.invuln = 1.2;
      resetPlayerOnly();
      if (polished) state.cameraReady = false;
    }

    function win() {
      state.won = true;
      var goal = state.entities.filter(function (e) { return e.role === "goal"; })[0];
      if (goal) {
        burst(goal.x + goal.w / 2, goal.y + goal.h / 2, goal.color, 60, 360, 1.2);
        burst(goal.x + goal.w / 2, goal.y + goal.h / 2, "#ffffff", 30, 260, 1);
      }
      var save = window.DigitBox && window.DigitBox.save;
      if (state.score > best) {
        best = state.score;
        if (save) window.DigitBox.save("best", String(best)).catch(function () {});
      }
      if (polished && (!bestTime || state.time < bestTime)) {
        state.newBest = !!bestTime;
        bestTime = state.time;
        if (save) window.DigitBox.save("bestTime", bestTime.toFixed(2)).catch(function () {});
      }
    }

    // ---- Classic renderer (unchanged from 1.0) -------------------------------
    function drawClassic() {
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

    // ---- Polished renderer --------------------------------------------------
    function makeFloorPattern() {
      var size = 96;
      var tile = document.createElement("canvas");
      tile.width = size;
      tile.height = size;
      var t = tile.getContext("2d");
      var bg = scene.world.background;
      var half = size / 2;
      var tones = [0.02, -0.025, -0.008, 0.03];
      for (var i = 0; i < 4; i++) {
        var x = (i % 2) * half;
        var y = Math.floor(i / 2) * half;
        t.fillStyle = shade(bg, tones[i]);
        t.fillRect(x, y, half, half);
        t.fillStyle = shade(bg, 0.07, 0.6);
        t.fillRect(x + 1, y + 1, half - 2, 1);
        t.fillStyle = shade(bg, -0.35, 0.8);
        t.fillRect(x, y + half - 1, half, 1);
        t.fillRect(x + half - 1, y, 1, half);
      }
      // A few specks so the stone doesn't look flat.
      var seed = 7;
      for (var k = 0; k < 26; k++) {
        seed = (seed * 9301 + 49297) % 233280;
        var sx = (seed / 233280) * size;
        seed = (seed * 9301 + 49297) % 233280;
        var sy = (seed / 233280) * size;
        t.fillStyle = k % 2 ? shade(bg, 0.12, 0.5) : shade(bg, -0.3, 0.5);
        t.fillRect(sx, sy, 2, 2);
      }
      return ctx.createPattern(tile, "repeat");
    }

    function drawBackdrop(viewW, viewH, ratio) {
      var bg = scene.world.background;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      var sky = ctx.createLinearGradient(0, 0, 0, viewH);
      sky.addColorStop(0, shade(bg, -0.35));
      sky.addColorStop(0.6, bg);
      sky.addColorStop(1, shade(bg, 0.12));
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, viewW, viewH);
      // Twinkling stars with slow parallax.
      var cam = state.camera;
      for (var i = 0; i < 70; i++) {
        var sx = ((i * 137.5 - cam.x * 0.08) % (viewW + 40) + viewW + 40) % (viewW + 40) - 20;
        var sy = ((i * 89.3) % (viewH * 0.6));
        var tw = 0.35 + 0.35 * Math.sin(state.clock * 2 + i);
        ctx.fillStyle = "rgba(255,255,255," + tw.toFixed(2) + ")";
        ctx.fillRect(sx, sy, i % 5 === 0 ? 2 : 1, i % 5 === 0 ? 2 : 1);
      }
      // Two layers of rolling hills.
      [[0.15, 0.04, 0.62, 46], [0.35, -0.28, 0.76, 34]].forEach(function (layer) {
        ctx.fillStyle = shade(bg, layer[1]);
        ctx.beginPath();
        ctx.moveTo(0, viewH);
        for (var x = 0; x <= viewW + 16; x += 16) {
          var wx = x + cam.x * layer[0];
          var y = viewH * layer[2] + Math.sin(wx * 0.004) * layer[3] + Math.sin(wx * 0.011 + 1.7) * layer[3] * 0.4 - cam.y * layer[0] * 0.3;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(viewW, viewH);
        ctx.closePath();
        ctx.fill();
      });
    }

    function eyes(e, cx, cy, size, fx, fy, angry) {
      var gap = size * 0.9;
      var ex = fx * size * 0.35;
      var ey = fy * size * 0.35;
      for (var side = -1; side <= 1; side += 2) {
        var x = cx + side * gap / 2 + ex * 0.6;
        var y = cy + ey * 0.6;
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.ellipse(x, y, size * 0.42, size * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(x + ex * 0.5, y + ey * 0.5, size * 0.22, 0, Math.PI * 2);
        ctx.fill();
        if (angry) {
          ctx.strokeStyle = "#0f172a";
          ctx.lineWidth = Math.max(1.5, size * 0.18);
          ctx.beginPath();
          ctx.moveTo(x - side * size * 0.45, y - size * 0.75);
          ctx.lineTo(x + side * size * 0.3, y - size * 0.45);
          ctx.stroke();
        }
      }
    }

    function drawEntity(e, t) {
      var img = e.sprite && sprites[e.sprite];
      var cx = e.x + e.w / 2;
      var cy = e.y + e.h / 2;
      var phase = (e.originX || e.x) * 0.013;

      if (e.role === "text") {
        ctx.save();
        ctx.font = "700 " + Math.max(10, e.h) + "px system-ui, sans-serif";
        ctx.textBaseline = "top";
        ctx.shadowColor = "rgba(0,0,0,.7)";
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = e.color;
        ctx.fillText(e.text, e.x, e.y);
        ctx.restore();
        return;
      }

      // Soft ground shadow for things that stand in a top-down world.
      if (topdown && (e.role === "player" || e.role === "enemy" || e.role === "coin")) {
        ctx.fillStyle = "rgba(0,0,0,.35)";
        ctx.beginPath();
        ctx.ellipse(cx, e.y + e.h + 2, e.w * 0.45, Math.max(3, e.h * 0.16), 0, 0, Math.PI * 2);
        ctx.fill();
      }

      if (img && img.complete && img.naturalWidth) {
        if (e.role === "player" && state.invuln > 0 && Math.floor(t * 12) % 2) return;
        ctx.drawImage(img, e.x, e.y, e.w, e.h);
        return;
      }

      if (e.role === "solid") {
        if (topdown) {
          var lip = Math.min(14, e.h * 0.35);
          ctx.fillStyle = "rgba(0,0,0,.4)";
          ctx.fillRect(e.x + 6, e.y + 8, e.w, e.h);
          ctx.fillStyle = shade(e.color, -0.35);
          ctx.fillRect(e.x, e.y, e.w, e.h);
          var top = ctx.createLinearGradient(0, e.y, 0, e.y + e.h - lip);
          top.addColorStop(0, shade(e.color, 0.12));
          top.addColorStop(1, e.color);
          ctx.fillStyle = top;
          ctx.fillRect(e.x, e.y, e.w, Math.max(1, e.h - lip));
          // Stone courses on the top face.
          ctx.save();
          ctx.beginPath();
          ctx.rect(e.x, e.y, e.w, Math.max(1, e.h - lip));
          ctx.clip();
          ctx.strokeStyle = shade(e.color, -0.3, 0.55);
          ctx.lineWidth = 1;
          var row = 0;
          for (var by = e.y + 18; by < e.y + e.h - lip; by += 18, row++) {
            ctx.beginPath(); ctx.moveTo(e.x, by + 0.5); ctx.lineTo(e.x + e.w, by + 0.5); ctx.stroke();
          }
          row = 0;
          for (var ry = e.y; ry < e.y + e.h - lip; ry += 18, row++) {
            for (var bx = e.x + (row % 2 ? 18 : 36); bx < e.x + e.w; bx += 36) {
              ctx.beginPath(); ctx.moveTo(bx + 0.5, ry); ctx.lineTo(bx + 0.5, ry + 18); ctx.stroke();
            }
          }
          ctx.restore();
          ctx.fillStyle = shade(e.color, 0.3, 0.8);
          ctx.fillRect(e.x, e.y, e.w, 2);
        } else {
          ctx.fillStyle = "rgba(0,0,0,.3)";
          roundRect(ctx, e.x + 4, e.y + 6, e.w, e.h, 6);
          ctx.fill();
          var body = ctx.createLinearGradient(0, e.y, 0, e.y + e.h);
          body.addColorStop(0, shade(e.color, 0.08));
          body.addColorStop(1, shade(e.color, -0.3));
          ctx.fillStyle = body;
          roundRect(ctx, e.x, e.y, e.w, e.h, 6);
          ctx.fill();
          ctx.fillStyle = shade(e.color, 0.35);
          roundRect(ctx, e.x, e.y, e.w, Math.min(7, e.h), 4);
          ctx.fill();
          ctx.fillStyle = shade(e.color, 0.6, 0.5);
          ctx.fillRect(e.x + 6, e.y + 1, Math.max(0, e.w - 12), 1);
        }
        return;
      }

      if (e.role === "coin") {
        var bob = Math.sin(t * 3 + phase) * 3;
        ctx.save();
        ctx.shadowColor = e.color;
        ctx.shadowBlur = 18;
        if (topdown) {
          var gx = cx, gy = cy + bob - 3, rw = e.w / 2, rh = e.h * 0.62;
          ctx.fillStyle = e.color;
          ctx.beginPath();
          ctx.moveTo(gx, gy - rh); ctx.lineTo(gx + rw, gy - rh * 0.2); ctx.lineTo(gx, gy + rh); ctx.lineTo(gx - rw, gy - rh * 0.2);
          ctx.closePath();
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.fillStyle = shade(e.color, 0.55);
          ctx.beginPath();
          ctx.moveTo(gx, gy - rh); ctx.lineTo(gx - rw, gy - rh * 0.2); ctx.lineTo(gx - rw * 0.2, gy - rh * 0.1);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = shade(e.color, -0.3);
          ctx.beginPath();
          ctx.moveTo(gx + rw, gy - rh * 0.2); ctx.lineTo(gx, gy + rh); ctx.lineTo(gx + rw * 0.15, gy - rh * 0.1);
          ctx.closePath();
          ctx.fill();
        } else {
          var spin = Math.abs(Math.cos(t * 2.6 + phase));
          var rx = Math.max(e.w * 0.08, (e.w / 2) * spin);
          ctx.fillStyle = shade(e.color, -0.25);
          ctx.beginPath();
          ctx.ellipse(cx, cy + bob, rx, e.h / 2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.fillStyle = e.color;
          ctx.beginPath();
          ctx.ellipse(cx, cy + bob, rx * 0.72, e.h * 0.36, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = shade(e.color, 0.6, 0.9);
          ctx.fillRect(cx - rx * 0.3, cy + bob - e.h * 0.25, Math.max(1, rx * 0.2), e.h * 0.3);
        }
        ctx.restore();
        // An occasional glint.
        var g = (t * 0.7 + phase) % 2.2;
        if (g < 0.35) {
          var s = Math.sin((g / 0.35) * Math.PI) * 6;
          ctx.strokeStyle = "rgba(255,255,255,.9)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(cx + e.w * 0.3 - s, cy - e.h * 0.35 + bob); ctx.lineTo(cx + e.w * 0.3 + s, cy - e.h * 0.35 + bob);
          ctx.moveTo(cx + e.w * 0.3, cy - e.h * 0.35 + bob - s); ctx.lineTo(cx + e.w * 0.3, cy - e.h * 0.35 + bob + s);
          ctx.stroke();
        }
        return;
      }

      if (e.role === "hazard") {
        ctx.fillStyle = shade(e.color, -0.55);
        roundRect(ctx, e.x, e.y + e.h * 0.7, e.w, e.h * 0.3, 3);
        ctx.fill();
        var count = Math.max(1, Math.round(e.w / 16));
        var sw = e.w / count;
        var rows = topdown && e.h > 28 ? Math.max(1, Math.round(e.h / 24)) : 1;
        var sh = e.h / rows;
        for (var r = 0; r < rows; r++) {
          for (var i = 0; i < count; i++) {
            var x0 = e.x + i * sw;
            var y0 = e.y + r * sh;
            var spike = ctx.createLinearGradient(0, y0, 0, y0 + sh);
            spike.addColorStop(0, shade(e.color, 0.55));
            spike.addColorStop(1, shade(e.color, -0.25));
            ctx.fillStyle = spike;
            ctx.beginPath();
            ctx.moveTo(x0 + 1, y0 + sh);
            ctx.lineTo(x0 + sw / 2, y0 + 1);
            ctx.lineTo(x0 + sw - 1, y0 + sh);
            ctx.closePath();
            ctx.fill();
          }
        }
        return;
      }

      if (e.role === "enemy") {
        var hop = Math.abs(Math.sin(t * 9 + phase)) * 2.5;
        var ex = e.x, ey = e.y - hop;
        if (topdown && e.chase > 0) {
          ctx.fillStyle = e.chasing ? "rgba(248,113,113,.10)" : "rgba(248,113,113,.045)";
          ctx.beginPath();
          ctx.arc(cx, cy, e.chase, 0, Math.PI * 2);
          ctx.fill();
        }
        var eb = ctx.createLinearGradient(0, ey, 0, ey + e.h);
        eb.addColorStop(0, shade(e.color, 0.2));
        eb.addColorStop(1, shade(e.color, -0.3));
        ctx.fillStyle = eb;
        roundRect(ctx, ex, ey, e.w, e.h, Math.min(e.w, e.h) * 0.38);
        ctx.fill();
        ctx.fillStyle = shade(e.color, 0.5, 0.35);
        roundRect(ctx, ex + e.w * 0.15, ey + 3, e.w * 0.7, e.h * 0.18, 4);
        ctx.fill();
        eyes(e, cx, ey + e.h * 0.42, Math.min(e.w, e.h) * 0.24, e.faceX || 0, e.faceY || 0, true);
        if (e.chasing) {
          ctx.fillStyle = "#fef08a";
          ctx.font = "900 " + Math.round(e.h * 0.7) + "px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillText("!", cx, ey - 2);
          ctx.textAlign = "left";
        }
        return;
      }

      if (e.role === "player") {
        if (state.invuln > 0 && Math.floor(t * 12) % 2) return;
        var sq = topdown ? 0 : state.squash;
        var pw = e.w * (1 + sq);
        var ph = e.h * (1 - sq);
        var px = cx - pw / 2;
        var py = e.y + e.h - ph;
        ctx.save();
        ctx.shadowColor = shade(e.color, 0.2, 0.7);
        ctx.shadowBlur = 14;
        var pb = ctx.createLinearGradient(0, py, 0, py + ph);
        pb.addColorStop(0, shade(e.color, 0.25));
        pb.addColorStop(1, shade(e.color, -0.25));
        ctx.fillStyle = pb;
        roundRect(ctx, px, py, pw, ph, Math.min(pw, ph) * 0.3);
        ctx.fill();
        ctx.restore();
        // Visor band and eyes looking where the player moves.
        var fx = e.faceX || 1;
        var fy = topdown ? e.faceY || 0 : 0;
        ctx.fillStyle = "rgba(15,23,42,.85)";
        roundRect(ctx, px + pw * 0.12 + fx * pw * 0.06, py + ph * 0.22 + fy * ph * 0.06, pw * 0.76, ph * 0.3, ph * 0.12);
        ctx.fill();
        ctx.fillStyle = "#e0f2fe";
        for (var side = -1; side <= 1; side += 2) {
          ctx.beginPath();
          ctx.ellipse(cx + fx * pw * 0.1 + side * pw * 0.17, py + ph * 0.37 + fy * ph * 0.06, pw * 0.07, ph * 0.08, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = shade(e.color, 0.7, 0.6);
        ctx.fillRect(px + pw * 0.2, py + 2, pw * 0.6, 2);
        return;
      }

      if (e.role === "goal") {
        var open = !state.entities.some(function (c) { return c.role === "coin" && c.alive; });
        var rx2 = e.w / 2, ry2 = e.h / 2;
        ctx.save();
        if (open) { ctx.shadowColor = e.color; ctx.shadowBlur = 30; }
        var core = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx2, ry2));
        core.addColorStop(0, open ? "#ffffff" : shade(e.color, -0.4));
        core.addColorStop(0.35, open ? shade(e.color, 0.35) : shade(e.color, -0.55));
        core.addColorStop(1, open ? shade(e.color, -0.2, 0.9) : shade(e.color, -0.75, 0.9));
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx2, ry2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.lineWidth = 2.5;
        for (var k = 0; k < 3; k++) {
          var a = t * (open ? 2.4 : 0.5) * (k % 2 ? -1 : 1) + k * 2.1;
          var f = 0.95 - k * 0.2;
          ctx.strokeStyle = open ? shade(e.color, 0.5, 0.85 - k * 0.2) : "rgba(148,163,184," + (0.45 - k * 0.1) + ")";
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx2 * f, ry2 * f, 0, a, a + Math.PI * 1.2);
          ctx.stroke();
        }
        if (!open) {
          var ls = Math.min(e.w, e.h) * 0.32;
          ctx.strokeStyle = "#cbd5e1";
          ctx.lineWidth = ls * 0.18;
          ctx.beginPath();
          ctx.arc(cx, cy - ls * 0.2, ls * 0.32, Math.PI, 0);
          ctx.stroke();
          ctx.fillStyle = "#cbd5e1";
          roundRect(ctx, cx - ls * 0.5, cy - ls * 0.2, ls, ls * 0.75, ls * 0.12);
          ctx.fill();
          ctx.fillStyle = "#334155";
          ctx.fillRect(cx - ls * 0.06, cy + ls * 0.02, ls * 0.12, ls * 0.28);
        }
        return;
      }

      if (e.role === "decor") {
        if (e.glow > 0) {
          // A wall torch or lamp.
          ctx.fillStyle = shade(e.color, -0.2);
          roundRect(ctx, cx - e.w * 0.3, e.y + e.h * 0.45, e.w * 0.6, e.h * 0.55, 2);
          ctx.fill();
          ctx.fillStyle = shade(e.color, 0.2);
          ctx.fillRect(cx - e.w * 0.5, e.y + e.h * 0.4, e.w, 3);
          var flick = 1 + Math.sin(t * 17 + phase * 5) * 0.08 + Math.sin(t * 7.3 + phase) * 0.06;
          ctx.save();
          ctx.shadowColor = "#fb923c";
          ctx.shadowBlur = 22;
          ctx.fillStyle = "#f97316";
          ctx.beginPath();
          ctx.ellipse(cx, e.y + e.h * 0.22, e.w * 0.42 * flick, e.h * 0.3 * flick, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fde68a";
          ctx.beginPath();
          ctx.ellipse(cx, e.y + e.h * 0.27, e.w * 0.2 * flick, e.h * 0.16 * flick, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = shade(e.color, 0, 0.85);
          roundRect(ctx, e.x, e.y, e.w, e.h, Math.min(e.w, e.h) * 0.2);
          ctx.fill();
          ctx.strokeStyle = shade(e.color, 0.25, 0.6);
          ctx.lineWidth = 2;
          roundRect(ctx, e.x + 3, e.y + 3, e.w - 6, e.h - 6, Math.min(e.w, e.h) * 0.16);
          ctx.stroke();
          if (e.w >= 60 && e.h >= 60) {
            // A woven motif so large decorations read as rugs or banners.
            var mw = e.w * 0.32, mh = e.h * 0.32;
            ctx.strokeStyle = shade(e.color, 0.4, 0.45);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(cx, cy - mh); ctx.lineTo(cx + mw, cy); ctx.lineTo(cx, cy + mh); ctx.lineTo(cx - mw, cy);
            ctx.closePath();
            ctx.stroke();
            ctx.fillStyle = shade(e.color, 0.3, 0.35);
            ctx.beginPath();
            ctx.moveTo(cx, cy - mh * 0.45); ctx.lineTo(cx + mw * 0.45, cy); ctx.lineTo(cx, cy + mh * 0.45); ctx.lineTo(cx - mw * 0.45, cy);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = shade(e.color, 0.2, 0.35);
            ctx.setLineDash([3, 5]);
            roundRect(ctx, e.x + 9, e.y + 9, e.w - 18, e.h - 18, Math.min(e.w, e.h) * 0.1);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
        return;
      }
    }

    function drawLighting(s, ox, oy, t) {
      var darkness = scene.settings.lighting;
      if (darkness <= 0) return;
      if (!lightCanvas) lightCanvas = document.createElement("canvas");
      if (lightCanvas.width !== canvas.width || lightCanvas.height !== canvas.height) {
        lightCanvas.width = canvas.width;
        lightCanvas.height = canvas.height;
      }
      var l = lightCanvas.getContext("2d");
      l.setTransform(1, 0, 0, 1, 0, 0);
      l.globalCompositeOperation = "source-over";
      l.clearRect(0, 0, lightCanvas.width, lightCanvas.height);
      l.fillStyle = "rgba(4,6,18," + darkness + ")";
      l.fillRect(0, 0, lightCanvas.width, lightCanvas.height);
      l.globalCompositeOperation = "destination-out";
      l.setTransform(s, 0, 0, s, ox, oy);
      var lights = [];
      var open = !state.entities.some(function (c) { return c.role === "coin" && c.alive; });
      state.entities.forEach(function (e) {
        if (!e.alive) return;
        var cx = e.x + e.w / 2, cy = e.y + e.h / 2;
        if (e.role === "player") lights.push([cx, cy, 250 + Math.sin(t * 3) * 6]);
        else if (e.role === "decor" && e.glow > 0) lights.push([cx, e.y + e.h * 0.25, e.glow * (1 + Math.sin(t * 13 + e.x) * 0.04)]);
        else if (e.role === "coin") lights.push([cx, cy, 70]);
        else if (e.role === "goal") lights.push([cx, cy, open ? 190 : 80]);
        else if (e.role === "enemy") lights.push([cx, cy, 46]);
      });
      lights.forEach(function (light) {
        var g = l.createRadialGradient(light[0], light[1], 0, light[0], light[1], light[2]);
        g.addColorStop(0, "rgba(0,0,0,1)");
        g.addColorStop(0.45, "rgba(0,0,0,.75)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        l.fillStyle = g;
        l.beginPath();
        l.arc(light[0], light[1], light[2], 0, Math.PI * 2);
        l.fill();
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(lightCanvas, 0, 0);
      // Warm bloom around torches.
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.setTransform(s, 0, 0, s, ox, oy);
      state.entities.forEach(function (e) {
        if (e.role !== "decor" || !(e.glow > 0)) return;
        var cx = e.x + e.w / 2, cy = e.y + e.h * 0.25, r = e.glow * 0.7;
        var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, "rgba(251,146,60,.22)");
        g.addColorStop(1, "rgba(251,146,60,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    }

    function panel(x, y, w, h) {
      ctx.fillStyle = "rgba(8,12,28,.72)";
      roundRect(ctx, x, y, w, h, 12);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.12)";
      ctx.lineWidth = 1;
      roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 12);
      ctx.stroke();
    }

    function drawHud(viewW, viewH) {
      var font = "system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.textBaseline = "middle";
      var hearts = Math.min(state.lives, 10);
      var w = 28 + hearts * 22 + (state.lives > 10 ? 40 : 0) + 18 + 86 + (totalCoins ? 84 : 0);
      panel(12, 12, w, 40);
      var x = 30;
      for (var i = 0; i < hearts; i++) {
        heart(ctx, x + i * 22, 23, 17);
        ctx.fillStyle = "#f43f5e";
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,.35)";
        ctx.fillRect(x + i * 22 - 5, 27, 3, 3);
      }
      x += hearts * 22;
      ctx.font = "700 15px " + font;
      ctx.fillStyle = "#fff";
      if (state.lives > 10) { ctx.fillText("\u00D7 " + state.lives, x - 4, 32); x += 40; }
      if (totalCoins) {
        ctx.fillStyle = topdown ? "#22d3ee" : "#facc15";
        ctx.beginPath();
        if (topdown) { ctx.moveTo(x + 8, 23); ctx.lineTo(x + 15, 30); ctx.lineTo(x + 8, 41); ctx.lineTo(x + 1, 30); }
        else ctx.arc(x + 8, 32, 7, 0, Math.PI * 2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.fillText(collected() + "/" + totalCoins, x + 22, 32);
        x += 84;
      }
      ctx.fillStyle = "rgba(255,255,255,.7)";
      ctx.font = "600 15px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText("\u23F1 " + formatTime(state.time), x, 32);

      if (bestTime) {
        ctx.font = "600 13px " + font;
        var label = "Best " + formatTime(bestTime);
        var bw = ctx.measureText(label).width + 24;
        panel(12, 58, bw, 28);
        ctx.fillStyle = "#fde68a";
        ctx.fillText(label, 24, 72);
      }

      if (state.toast) {
        var a = Math.min(1, state.toast.t * 6, (2.4 - state.toast.t) * 2.5);
        ctx.save();
        ctx.globalAlpha = Math.max(0, a);
        ctx.font = "700 17px " + font;
        var tw = ctx.measureText(state.toast.text).width + 36;
        var ty = 74 - (1 - Math.min(1, state.toast.t * 5)) * 12;
        panel(viewW / 2 - tw / 2, ty - 18, tw, 36);
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.fillText(state.toast.text, viewW / 2, ty);
        ctx.restore();
        ctx.textAlign = "left";
      }
    }

    function drawMinimap(viewW, viewH, scale) {
      var W = scene.world.width, H = scene.world.height;
      if (W <= viewW / scale * 1.05 && H <= viewH / scale * 1.05) return;
      var mw = Math.min(180, viewW * 0.22);
      var k = mw / W;
      var mh = H * k;
      if (mh > 150) { k = 150 / H; mh = 150; mw = W * k; }
      var x0 = viewW - mw - 16, y0 = 16;
      panel(x0 - 6, y0 - 6, mw + 12, mh + 12);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y0, mw, mh);
      ctx.clip();
      ctx.fillStyle = shade(scene.world.background, 0.08, 0.9);
      ctx.fillRect(x0, y0, mw, mh);
      state.entities.forEach(function (e) {
        if (!e.alive) return;
        if (e.role === "solid") { ctx.fillStyle = "rgba(203,213,225,.55)"; ctx.fillRect(x0 + e.x * k, y0 + e.y * k, Math.max(1, e.w * k), Math.max(1, e.h * k)); }
      });
      var pulse = 1 + Math.sin(state.clock * 6) * 0.3;
      state.entities.forEach(function (e) {
        if (!e.alive) return;
        var cx = x0 + (e.x + e.w / 2) * k, cy = y0 + (e.y + e.h / 2) * k;
        var color = e.role === "coin" ? e.color : e.role === "goal" ? e.color : e.role === "enemy" ? "#f87171" : e.role === "player" ? "#fff" : null;
        if (!color) return;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, e.role === "player" ? 3 * pulse : e.role === "goal" ? 3.5 : 2, 0, Math.PI * 2);
        ctx.fill();
      });
      // The part of the map on screen.
      ctx.strokeStyle = "rgba(255,255,255,.45)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + state.camera.x * k + 0.5, y0 + state.camera.y * k + 0.5, viewW / scale * k, viewH / scale * k);
      ctx.restore();
    }

    function drawCard(viewW, viewH, t) {
      var font = "system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillStyle = "rgba(2,4,12,.62)";
      ctx.fillRect(0, 0, viewW, viewH);
      var cw = Math.min(520, viewW - 32);
      var lines = [];
      var title, sub;
      if (!state.started) {
        title = scene.settings.title;
        sub = scene.settings.intro;
        lines.push(topdown ? "Arrow keys or WASD to move" : "Arrow keys or WASD to move \u00B7 Space to jump");
      } else if (state.won) {
        title = scene.settings.winText;
        sub = "";
        lines.push("Time " + formatTime(state.time) + (state.newBest ? "  \u00B7  New best!" : ""));
        if (totalCoins) lines.push((topdown ? "Crystals " : "Coins ") + collected() + " / " + totalCoins + "  \u00B7  Lives left " + state.lives);
      } else {
        title = "Game over";
        sub = totalCoins ? "You collected " + collected() + " of " + totalCoins + "." : "";
      }
      var ch = 150 + (sub ? 28 : 0) + lines.length * 24;
      var cx = viewW / 2 - cw / 2, cy = viewH / 2 - ch / 2;
      var enter = Math.min(1, t * 4);
      cy += (1 - enter) * 20;
      ctx.save();
      ctx.globalAlpha = enter;
      ctx.shadowColor = "rgba(0,0,0,.6)";
      ctx.shadowBlur = 40;
      panel(cx, cy, cw, ch);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = enter;
      var accent = ctx.createLinearGradient(cx, 0, cx + cw, 0);
      accent.addColorStop(0, "#a78bfa");
      accent.addColorStop(1, "#22d3ee");
      ctx.fillStyle = accent;
      ctx.fillRect(cx + 24, cy, cw - 48, 3);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fff";
      ctx.shadowColor = state.over ? "rgba(248,113,113,.8)" : "rgba(167,139,250,.9)";
      ctx.shadowBlur = 18;
      var size = 40;
      ctx.font = "800 " + size + "px " + font;
      while (size > 20 && ctx.measureText(title).width > cw - 48) { size -= 2; ctx.font = "800 " + size + "px " + font; }
      var y = cy + 52;
      ctx.fillText(title, viewW / 2, y);
      ctx.shadowBlur = 0;
      y += 38;
      if (sub) {
        ctx.font = "500 16px " + font;
        ctx.fillStyle = "rgba(226,232,240,.9)";
        ctx.fillText(sub, viewW / 2, y, cw - 40);
        y += 28;
      }
      ctx.font = "600 15px " + font;
      ctx.fillStyle = "rgba(203,213,225,.85)";
      lines.forEach(function (line) { ctx.fillText(line, viewW / 2, y, cw - 40); y += 24; });
      ctx.font = "700 15px " + font;
      ctx.fillStyle = "rgba(255,255,255," + (0.55 + Math.sin(state.clock * 4) * 0.35).toFixed(2) + ")";
      var touch = "ontouchstart" in window;
      ctx.fillText(!state.started ? (touch ? "Tap to begin" : "Press any key to begin") : touch ? "Tap to play again" : "Press Enter to play again", viewW / 2, cy + ch - 28);
      ctx.restore();
      ctx.textAlign = "left";
    }

    function drawPolished() {
      var ratio = window.devicePixelRatio || 1;
      var viewW = canvas.width / ratio;
      var viewH = canvas.height / ratio;
      var t = state.clock;
      var scale = state.scale || 1;
      var s = scale * ratio;
      var shakeX = state.shake ? (Math.random() - 0.5) * state.shake : 0;
      var shakeY = state.shake ? (Math.random() - 0.5) * state.shake : 0;
      var ox = (-state.camera.x * scale + shakeX) * ratio;
      var oy = (-state.camera.y * scale + shakeY) * ratio;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (topdown) {
        if (!floorPattern) floorPattern = makeFloorPattern();
        ctx.setTransform(s, 0, 0, s, ox, oy);
        ctx.fillStyle = floorPattern || scene.world.background;
        ctx.fillRect(0, 0, scene.world.width, scene.world.height);
      } else {
        drawBackdrop(viewW, viewH, ratio);
      }

      ctx.setTransform(s, 0, 0, s, ox, oy);
      var left = state.camera.x - 80, right = state.camera.x + viewW / scale + 80;
      var top = state.camera.y - 80, bottom = state.camera.y + viewH / scale + 80;
      state.drawList.forEach(function (e) {
        if (!e.alive) return;
        var reach = e.role === "enemy" && e.chase ? e.chase : 0;
        if (e.x + e.w + reach < left || e.x - reach > right || e.y + e.h + reach < top || e.y - reach > bottom) return;
        drawEntity(e, t);
      });

      state.particles.forEach(function (p) {
        ctx.globalAlpha = Math.max(0, p.life / p.max);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      });
      ctx.globalAlpha = 1;

      drawLighting(s, ox, oy, t);

      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      var vignette = ctx.createRadialGradient(viewW / 2, viewH / 2, Math.min(viewW, viewH) * 0.35, viewW / 2, viewH / 2, Math.max(viewW, viewH) * 0.75);
      vignette.addColorStop(0, "rgba(0,0,0,0)");
      vignette.addColorStop(1, "rgba(0,0,0,.5)");
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, viewW, viewH);
      if (state.flash > 0) {
        ctx.fillStyle = "rgba(239,68,68," + (state.flash * 0.28).toFixed(3) + ")";
        ctx.fillRect(0, 0, viewW, viewH);
      }

      if (state.started) {
        drawHud(viewW, viewH);
        if (topdown) drawMinimap(viewW, viewH, scale);
      }
      if (!state.started || state.won || state.over) {
        if (!state.cardAt) state.cardAt = t;
        drawCard(viewW, viewH, t - state.cardAt);
      } else {
        state.cardAt = 0;
      }
    }

    var last = performance.now();
    function frame(time) {
      var dt = Math.min(0.033, (time - last) / 1000);
      last = time;
      step(dt);
      if (polished) drawPolished(); else drawClassic();
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    canvas.addEventListener("pointerdown", function () {
      if (begin()) return;
      if (state.won || state.over) reset(true);
    });

    if (window.DigitBox && window.DigitBox.load) {
      window.DigitBox.load("best").then(function (value) { best = Number(value) || 0; }).catch(function () {});
      if (polished) window.DigitBox.load("bestTime").then(function (value) { bestTime = Number(value) || 0; }).catch(function () {});
    }
    document.title = scene.settings.title;
  }

  window.DigitBoxEngine = { normalizeScene: normalizeScene, start: start, version: "1.1" };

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
