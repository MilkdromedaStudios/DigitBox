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
  { title: "Sky Hopper", controls: "platformer", lives: 3, winText: "Level complete!" },
  { width: 2400, height: 640, background: "#1e1b4b", gravity: 1800 },
  [
    { id: "player", role: "player", x: 80, y: 420, w: 32, h: 44, color: "#a78bfa", speed: 280, jump: 720 },
    { id: "ground1", role: "solid", x: 0, y: 580, w: 900, h: 60, color: "#334155" },
    { id: "ground2", role: "solid", x: 1050, y: 580, w: 700, h: 60, color: "#334155" },
    { id: "ground3", role: "solid", x: 1900, y: 580, w: 500, h: 60, color: "#334155" },
    { id: "ledge1", role: "solid", x: 420, y: 450, w: 160, h: 20, color: "#475569" },
    { id: "ledge2", role: "solid", x: 700, y: 360, w: 160, h: 20, color: "#475569" },
    { id: "ledge3", role: "solid", x: 1300, y: 430, w: 200, h: 20, color: "#475569" },
    { id: "coin1", role: "coin", x: 480, y: 400, w: 22, h: 22, color: "#facc15" },
    { id: "coin2", role: "coin", x: 760, y: 310, w: 22, h: 22, color: "#facc15" },
    { id: "coin3", role: "coin", x: 1390, y: 380, w: 22, h: 22, color: "#facc15" },
    { id: "spikes", role: "hazard", x: 1500, y: 560, w: 80, h: 20, color: "#ef4444" },
    { id: "slime", role: "enemy", x: 1950, y: 548, w: 32, h: 32, color: "#22c55e", speed: 90, patrol: 260 },
    { id: "goal", role: "goal", x: 2320, y: 500, w: 40, h: 80, color: "#38bdf8" },
    { id: "hint", role: "text", x: 80, y: 60, w: 300, h: 22, color: "#e2e8f0", text: "Collect every coin, then reach the blue door" },
  ]
);

const topdown = scene(
  { title: "Crystal Maze", controls: "topdown", lives: 3, winText: "You escaped the maze!" },
  { width: 1200, height: 900, background: "#052e16", gravity: 0 },
  [
    { id: "player", role: "player", x: 60, y: 60, w: 28, h: 28, color: "#fde047", speed: 240 },
    { id: "wallTop", role: "solid", x: 0, y: 0, w: 1200, h: 20, color: "#14532d" },
    { id: "wallBottom", role: "solid", x: 0, y: 880, w: 1200, h: 20, color: "#14532d" },
    { id: "wallLeft", role: "solid", x: 0, y: 0, w: 20, h: 900, color: "#14532d" },
    { id: "wallRight", role: "solid", x: 1180, y: 0, w: 20, h: 900, color: "#14532d" },
    { id: "wall1", role: "solid", x: 200, y: 20, w: 30, h: 600, color: "#166534" },
    { id: "wall2", role: "solid", x: 450, y: 280, w: 30, h: 600, color: "#166534" },
    { id: "wall3", role: "solid", x: 700, y: 20, w: 30, h: 600, color: "#166534" },
    { id: "wall4", role: "solid", x: 950, y: 280, w: 30, h: 600, color: "#166534" },
    { id: "gem1", role: "coin", x: 320, y: 800, w: 24, h: 24, color: "#22d3ee" },
    { id: "gem2", role: "coin", x: 580, y: 80, w: 24, h: 24, color: "#22d3ee" },
    { id: "gem3", role: "coin", x: 830, y: 800, w: 24, h: 24, color: "#22d3ee" },
    { id: "guard1", role: "enemy", x: 260, y: 700, w: 30, h: 30, color: "#f43f5e", speed: 120, patrol: 150 },
    { id: "guard2", role: "enemy", x: 760, y: 700, w: 30, h: 30, color: "#f43f5e", speed: 140, patrol: 150 },
    { id: "exit", role: "goal", x: 1080, y: 800, w: 60, h: 60, color: "#a3e635" },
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
    description: "Build levels in the visual editor: blocks, coins, hazards and a goal.",
    engine: "visual",
    vip: false,
    files: { "index.html": visualIndex("Sky Hopper"), "scene.json": platformer },
  },
  topdown: {
    name: "Top-down maze adventure",
    description: "A VIP visual template with walls, patrolling guards and gems.",
    engine: "visual",
    vip: true,
    files: { "index.html": visualIndex("Crystal Maze"), "scene.json": topdown },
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
