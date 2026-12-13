// Starter projects for DigitBox Studio. `vip: true` templates are only
// created for VIP accounts (checked in lib/platform/studio.mjs).

const BRIDGE = '<script src="/studio/bridge.js"></script>';

function visualIndex(title) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  ${BRIDGE}
  <script src="/studio/engine.js"></script>
</head>
<body>
  <canvas id="game"></canvas>
</body>
</html>
`;
}

function scene(settings, world, entities) {
  return JSON.stringify({ version: 1, settings, world, entities }, null, 2) + "\n";
}

const platformer = scene(
  {
    title: "Sky Hopper",
    controls: "platformer",
    lives: 3,
    winText: "Level complete!",
    style: "polished",
    intro: "Grab every coin, dodge the spikes and slime, then dive into the portal.",
  },
  { width: 2800, height: 720, background: "#312e81", gravity: 1900 },
  [
    { id: "player", role: "player", x: 80, y: 500, w: 32, h: 44, color: "#a78bfa", speed: 300, jump: 760 },
    { id: "ground1", role: "solid", x: 0, y: 640, w: 900, h: 80, color: "#4c1d95" },
    { id: "ground2", role: "solid", x: 1060, y: 640, w: 640, h: 80, color: "#4c1d95" },
    { id: "ground3", role: "solid", x: 1880, y: 640, w: 920, h: 80, color: "#4c1d95" },
    { id: "ledge1", role: "solid", x: 400, y: 520, w: 160, h: 24, color: "#6d28d9" },
    { id: "ledge2", role: "solid", x: 660, y: 420, w: 160, h: 24, color: "#6d28d9" },
    { id: "ledge3", role: "solid", x: 900, y: 320, w: 140, h: 24, color: "#6d28d9" },
    { id: "ledge4", role: "solid", x: 1280, y: 500, w: 200, h: 24, color: "#6d28d9" },
    { id: "ledge5", role: "solid", x: 1600, y: 400, w: 160, h: 24, color: "#6d28d9" },
    { id: "ledge6", role: "solid", x: 2200, y: 500, w: 180, h: 24, color: "#6d28d9" },
    { id: "tower", role: "solid", x: 2480, y: 440, w: 60, h: 200, color: "#5b21b6" },
    { id: "coin1", role: "coin", x: 469, y: 470, w: 22, h: 22, color: "#facc15" },
    { id: "coin2", role: "coin", x: 729, y: 370, w: 22, h: 22, color: "#facc15" },
    { id: "coin3", role: "coin", x: 959, y: 270, w: 22, h: 22, color: "#facc15" },
    { id: "coin4", role: "coin", x: 1369, y: 450, w: 22, h: 22, color: "#facc15" },
    { id: "coin5", role: "coin", x: 1669, y: 350, w: 22, h: 22, color: "#facc15" },
    { id: "coin6", role: "coin", x: 2279, y: 450, w: 22, h: 22, color: "#facc15" },
    { id: "coin7", role: "coin", x: 2499, y: 390, w: 22, h: 22, color: "#facc15" },
    { id: "spikes1", role: "hazard", x: 1500, y: 616, w: 96, h: 24, color: "#f43f5e" },
    { id: "spikes2", role: "hazard", x: 2040, y: 616, w: 64, h: 24, color: "#f43f5e" },
    { id: "slime1", role: "enemy", x: 1080, y: 606, w: 34, h: 34, color: "#22c55e", speed: 110, patrol: 300 },
    { id: "slime2", role: "enemy", x: 2140, y: 606, w: 34, h: 34, color: "#22c55e", speed: 140, patrol: 280 },
    { id: "goal", role: "goal", x: 2660, y: 540, w: 64, h: 96, color: "#38bdf8" },
    { id: "hint", role: "text", x: 80, y: 80, w: 300, h: 22, color: "#e2e8f0", text: "Collect every coin, then reach the portal" },
  ]
);

// Crystal Keep: a lit dungeon of six rooms joined by doorways. Walls sit on a
// 40px grid; the outer wall is 40px thick.
const WALL = "#57534e";
const TORCH = "#78350f";
const wall = (id, x, y, w, h) => ({ id, role: "solid", x, y, w, h, color: WALL });
const torch = (id, x, y) => ({ id, role: "decor", x, y, w: 14, h: 26, color: TORCH, glow: 210 });
const crystal = (id, x, y) => ({ id, role: "coin", x, y, w: 26, h: 26, color: "#22d3ee" });

const topdown = scene(
  {
    title: "Crystal Keep",
    controls: "topdown",
    lives: 3,
    winText: "You escaped the Keep!",
    style: "polished",
    lighting: 0.82,
    intro: "Six crystals light the way out. Keep to the torchlight and don't wake the warden.",
  },
  { width: 1600, height: 1200, background: "#1c1917", gravity: 0 },
  [
    { id: "rug", role: "decor", x: 80, y: 80, w: 200, h: 140, color: "#7f1d1d" },
    { id: "vaultRug", role: "decor", x: 1180, y: 120, w: 280, h: 300, color: "#4c1d95" },
    { id: "player", role: "player", x: 160, y: 136, w: 28, h: 30, color: "#fbbf24", speed: 250 },

    wall("outerTop", 0, 0, 1600, 40),
    wall("outerBottom", 0, 1160, 1600, 40),
    wall("outerLeft", 0, 40, 40, 1120),
    wall("outerRight", 1560, 40, 40, 1120),
    // West wall of the great hall: doors at y 240-360 and 840-960.
    wall("westA", 520, 40, 40, 200),
    wall("westB", 520, 360, 40, 480),
    wall("westC", 520, 960, 40, 200),
    // East wall: doors at y 520-640 and 1000-1100.
    wall("eastA", 1040, 40, 40, 480),
    wall("eastB", 1040, 640, 40, 360),
    wall("eastC", 1040, 1100, 40, 60),
    // Cross walls with doorways.
    wall("cellsA", 40, 600, 160, 40),
    wall("cellsB", 320, 600, 200, 40),
    wall("hallA", 560, 440, 200, 40),
    wall("hallB", 880, 440, 160, 40),
    wall("cryptA", 560, 800, 280, 40),
    wall("cryptB", 960, 800, 80, 40),
    wall("vaultA", 1080, 600, 160, 40),
    wall("vaultB", 1360, 600, 200, 40),
    // Pillars in the great hall.
    wall("pillar1", 680, 580, 40, 40),
    wall("pillar2", 880, 580, 40, 40),
    wall("pillar3", 680, 680, 40, 40),
    wall("pillar4", 880, 680, 40, 40),

    torch("torch1", 60, 44),
    torch("torch2", 440, 44),
    torch("torch3", 60, 1120),
    torch("torch4", 600, 44),
    torch("torch5", 980, 44),
    torch("torch6", 600, 484),
    torch("torch7", 1000, 760),
    torch("torch8", 1100, 44),
    torch("torch9", 1520, 44),
    torch("torch10", 1100, 644),
    torch("torch11", 1520, 1120),
    torch("torch12", 760, 1120),

    crystal("crystal1", 440, 500),
    crystal("crystal2", 80, 1080),
    crystal("crystal3", 980, 90),
    crystal("crystal4", 787, 637),
    crystal("crystal5", 600, 1100),
    crystal("crystal6", 1490, 90),

    { id: "spikes1", role: "hazard", x: 240, y: 760, w: 96, h: 48, color: "#94a3b8" },
    { id: "spikes2", role: "hazard", x: 680, y: 940, w: 120, h: 32, color: "#94a3b8" },
    { id: "spikes3", role: "hazard", x: 860, y: 1040, w: 120, h: 32, color: "#94a3b8" },
    { id: "spikes4", role: "hazard", x: 1240, y: 820, w: 160, h: 32, color: "#94a3b8" },

    { id: "ghoul1", role: "enemy", x: 80, y: 880, w: 30, h: 30, color: "#a3e635", speed: 120, patrol: 380 },
    { id: "ghoul2", role: "enemy", x: 800, y: 80, w: 30, h: 30, color: "#a3e635", speed: 130, patrol: 320, axis: "y" },
    { id: "ghoul3", role: "enemy", x: 580, y: 740, w: 30, h: 30, color: "#a3e635", speed: 150, patrol: 420 },
    { id: "ghoul4", role: "enemy", x: 1150, y: 680, w: 30, h: 30, color: "#a3e635", speed: 140, patrol: 440, axis: "y" },
    { id: "warden", role: "enemy", x: 1320, y: 280, w: 38, h: 38, color: "#e11d48", speed: 150, chase: 240 },

    { id: "exit", role: "goal", x: 1420, y: 1020, w: 76, h: 76, color: "#a78bfa" },
    { id: "hint", role: "text", x: 64, y: 250, w: 300, h: 16, color: "#fde68a", text: "Find all six crystals to open the portal" },
  ]
);

export const TEMPLATES = {
  blank: {
    name: "Blank HTML game",
    description: "One HTML file, a CSS file and a script. Write anything.",
    engine: "code",
    vip: false,
    files: {
      "index.html": `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>My DigitBox game</title>
  <link rel="stylesheet" href="style.css">
  ${BRIDGE}
</head>
<body>
  <main>
    <h1>My DigitBox game</h1>
    <p>Clicks: <strong id="count">0</strong></p>
    <button id="click">Click me</button>
  </main>
  <script src="game.js"></script>
</body>
</html>
`,
      "style.css": `body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0f172a; color: #f8fafc; font-family: system-ui, sans-serif; }
main { text-align: center; }
button { font: inherit; font-size: 1.25rem; padding: .75rem 1.5rem; border: 0; border-radius: 999px; background: #8b5cf6; color: white; cursor: pointer; }
`,
      "game.js": `// Your game code. DigitBox.save/load keep progress in the player's cloud save.
let count = 0;
const label = document.getElementById("count");

DigitBox.load("clicks").then((saved) => {
  count = Number(saved) || 0;
  label.textContent = count;
}).catch(() => {});

document.getElementById("click").addEventListener("click", () => {
  count += 1;
  label.textContent = count;
  DigitBox.save("clicks", String(count)).catch(() => {});
});
`,
    },
  },
  canvas: {
    name: "Canvas arcade starter",
    description: "A game loop, keyboard input and a moving player on a canvas.",
    engine: "code",
    vip: false,
    files: {
      "index.html": `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Canvas starter</title>
  <style>html,body{margin:0;height:100%;background:#020617;overflow:hidden}canvas{display:block}</style>
  ${BRIDGE}
</head>
<body>
  <canvas id="game"></canvas>
  <script src="main.js"></script>
</body>
</html>
`,
      "main.js": `const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const keys = new Set();
const player = { x: 100, y: 100, size: 28, speed: 260 };
const stars = Array.from({ length: 12 }, () => ({ x: Math.random() * 800, y: Math.random() * 500 }));
let score = 0;

function resize() { canvas.width = innerWidth; canvas.height = innerHeight; }
addEventListener("resize", resize);
resize();
addEventListener("keydown", (e) => keys.add(e.key));
addEventListener("keyup", (e) => keys.delete(e.key));

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  if (keys.has("ArrowLeft")) player.x -= player.speed * dt;
  if (keys.has("ArrowRight")) player.x += player.speed * dt;
  if (keys.has("ArrowUp")) player.y -= player.speed * dt;
  if (keys.has("ArrowDown")) player.y += player.speed * dt;

  for (const star of stars) {
    if (Math.hypot(star.x - player.x, star.y - player.y) < player.size) {
      score += 1;
      star.x = Math.random() * (canvas.width - 40) + 20;
      star.y = Math.random() * (canvas.height - 40) + 20;
    }
  }

  ctx.fillStyle = "#020617";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#facc15";
  for (const star of stars) ctx.fillRect(star.x - 6, star.y - 6, 12, 12);
  ctx.fillStyle = "#8b5cf6";
  ctx.beginPath();
  ctx.arc(player.x, player.y, player.size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = "600 18px system-ui";
  ctx.fillText("Score " + score, 16, 28);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
`,
    },
  },
  platformer: {
    name: "Visual platformer",
    description: "Sky Hopper: a polished run-and-jump level with coins, spikes, slimes and a portal.",
    engine: "visual",
    vip: false,
    files: { "index.html": visualIndex("Sky Hopper"), "scene.json": platformer },
  },
  topdown: {
    name: "Top-down dungeon adventure",
    description: "Crystal Keep: a torch-lit six-room dungeon with crystals, traps, ghouls, a warden who chases you, and a minimap.",
    engine: "visual",
    vip: true,
    files: { "index.html": visualIndex("Crystal Keep"), "scene.json": topdown },
  },
  physics: {
    name: "Physics bouncer (code)",
    description: "A VIP code template with gravity, bouncing balls and mouse input.",
    engine: "code",
    vip: true,
    files: {
      "index.html": `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Physics bouncer</title>
  <style>html,body{margin:0;height:100%;background:#0b1020;overflow:hidden}canvas{display:block;cursor:crosshair}</style>
  ${BRIDGE}
</head>
<body>
  <canvas id="game"></canvas>
  <script src="physics.js"></script>
</body>
</html>
`,
      "physics.js": `const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const balls = [];
const GRAVITY = 900;

function resize() { canvas.width = innerWidth; canvas.height = innerHeight; }
addEventListener("resize", resize);
resize();

canvas.addEventListener("pointerdown", (e) => {
  for (let i = 0; i < 5; i += 1) {
    balls.push({ x: e.clientX, y: e.clientY, vx: (Math.random() - 0.5) * 600, vy: -Math.random() * 500, r: 8 + Math.random() * 14, hue: Math.random() * 360 });
  }
  if (balls.length > 400) balls.splice(0, balls.length - 400);
});

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  ctx.fillStyle = "rgba(11,16,32,0.35)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const b of balls) {
    b.vy += GRAVITY * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.y + b.r > canvas.height) { b.y = canvas.height - b.r; b.vy *= -0.82; b.vx *= 0.99; }
    if (b.x - b.r < 0 || b.x + b.r > canvas.width) { b.vx *= -0.9; b.x = Math.max(b.r, Math.min(canvas.width - b.r, b.x)); }
    ctx.fillStyle = "hsl(" + b.hue + " 90% 60%)";
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#fff";
  ctx.font = "600 16px system-ui";
  ctx.fillText("Click to drop balls (" + balls.length + ")", 16, 28);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
`,
    },
  },
};

export function templateList(isVip) {
  return Object.entries(TEMPLATES).map(([id, t]) => ({ id, name: t.name, description: t.description, engine: t.engine, vip: t.vip, locked: t.vip && !isVip }));
}
