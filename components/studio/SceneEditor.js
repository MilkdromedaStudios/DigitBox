// Studio's visual level editor for DigitBox Engine projects (scene.json).
// Click to select, drag to move, drag the corner handle to resize, arrow
// keys to nudge, Delete to remove, Ctrl/Cmd+D to duplicate, Ctrl/Cmd+Z to
// undo. Every change is passed up as the new scene object; the IDE saves it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const ROLES = [
  { role: "player", label: "Player", color: "#a78bfa", w: 32, h: 44 },
  { role: "solid", label: "Block", color: "#475569", w: 160, h: 24 },
  { role: "coin", label: "Coin", color: "#facc15", w: 22, h: 22 },
  { role: "hazard", label: "Hazard", color: "#ef4444", w: 64, h: 20 },
  { role: "enemy", label: "Enemy", color: "#22c55e", w: 32, h: 32, patrol: 200, speed: 90 },
  { role: "goal", label: "Goal", color: "#38bdf8", w: 40, h: 80 },
  { role: "decor", label: "Decoration", color: "#64748b", w: 60, h: 60 },
  { role: "text", label: "Text", color: "#e2e8f0", w: 200, h: 22, text: "Hello!" },
];

const GRID = 10;
const snap = (v) => Math.round(v / GRID) * GRID;

export function parseScene(text) {
  try {
    const scene = JSON.parse(text);
    if (!scene || typeof scene !== "object" || !Array.isArray(scene.entities)) throw new Error("scene.json needs an entities list");
    return { scene: { version: 1, settings: {}, world: { width: 1600, height: 600, background: "#0f172a", gravity: 1800 }, ...scene }, error: null };
  } catch (error) {
    return { scene: null, error: error.message };
  }
}

function draw(ctx, scene, selectedId, zoom, sprites) {
  const { world } = scene;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
  ctx.fillStyle = world.background || "#0f172a";
  ctx.fillRect(0, 0, world.width, world.height);
  ctx.strokeStyle = "rgba(255,255,255,0.05)";
  ctx.lineWidth = 1 / zoom;
  for (let x = 0; x <= world.width; x += 50) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, world.height); ctx.stroke(); }
  for (let y = 0; y <= world.height; y += 50) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(world.width, y); ctx.stroke(); }
  for (const e of scene.entities) {
    const img = e.sprite && sprites[e.sprite];
    if (e.role === "text") {
      ctx.fillStyle = e.color || "#fff";
      ctx.font = `600 ${Math.max(10, e.h)}px system-ui, sans-serif`;
      ctx.textBaseline = "top";
      ctx.fillText(e.text || "", e.x, e.y);
    } else if (img && img.complete && img.naturalWidth) {
      ctx.drawImage(img, e.x, e.y, e.w, e.h);
    } else if (e.role === "coin") {
      ctx.fillStyle = e.color;
      ctx.beginPath();
      ctx.ellipse(e.x + e.w / 2, e.y + e.h / 2, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = e.color || "#94a3b8";
      ctx.fillRect(e.x, e.y, e.w, e.h);
    }
    if (e.role === "enemy" && e.patrol) {
      ctx.strokeStyle = "rgba(34,197,94,.6)";
      ctx.setLineDash([6 / zoom, 6 / zoom]);
      if (e.axis === "y") ctx.strokeRect(e.x + e.w + 4, e.y, 2, e.patrol + e.h);
      else ctx.strokeRect(e.x, e.y + e.h + 4, e.patrol + e.w, 2);
      ctx.setLineDash([]);
    }
    if (e.id === selectedId) {
      ctx.strokeStyle = "#f0abfc";
      ctx.lineWidth = 2 / zoom;
      ctx.strokeRect(e.x - 2 / zoom, e.y - 2 / zoom, e.w + 4 / zoom, e.h + 4 / zoom);
      ctx.fillStyle = "#f0abfc";
      ctx.fillRect(e.x + e.w - 5 / zoom, e.y + e.h - 5 / zoom, 10 / zoom, 10 / zoom);
    }
  }
}

export default function SceneEditor({ text, onChange, assetUrl, readOnly = false }) {
  const parsed = useMemo(() => parseScene(text), [text]);
  const scene = parsed.scene;
  const canvasRef = useRef(null);
  const [selectedId, setSelectedId] = useState(null);
  const [zoom, setZoom] = useState(0.6);
  const drag = useRef(null);
  const history = useRef([]);
  const sprites = useRef({});
  const [, setSpriteTick] = useState(0);

  const commit = useCallback((next, record = true) => {
    if (readOnly) return;
    if (record) history.current = [...history.current.slice(-49), text];
    onChange(JSON.stringify(next, null, 2) + "\n");
  }, [onChange, readOnly, text]);

  const selected = scene?.entities.find((e) => e.id === selectedId) || null;

  // Load sprite images (from the project's draft preview URL).
  useEffect(() => {
    if (!scene || !assetUrl) return;
    for (const e of scene.entities) {
      if (e.sprite && !sprites.current[e.sprite]) {
        const img = new Image();
        img.onload = () => setSpriteTick((t) => t + 1);
        img.src = assetUrl(e.sprite);
        sprites.current[e.sprite] = img;
      }
    }
  }, [scene, assetUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !scene) return;
    canvas.width = Math.ceil(scene.world.width * zoom);
    canvas.height = Math.ceil(scene.world.height * zoom);
    draw(canvas.getContext("2d"), scene, selectedId, zoom, sprites.current);
  });

  const point = (event) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom };
  };

  const onPointerDown = (event) => {
    if (!scene) return;
    const p = point(event);
    canvasRef.current.setPointerCapture(event.pointerId);
    if (selected && Math.abs(p.x - (selected.x + selected.w)) < 10 / zoom && Math.abs(p.y - (selected.y + selected.h)) < 10 / zoom) {
      drag.current = { mode: "resize", id: selected.id, start: p, orig: { ...selected }, base: text };
      return;
    }
    const hit = [...scene.entities].reverse().find((e) => p.x >= e.x && p.x <= e.x + e.w && p.y >= e.y && p.y <= e.y + e.h);
    setSelectedId(hit ? hit.id : null);
    if (hit) drag.current = { mode: "move", id: hit.id, start: p, orig: { ...hit }, base: text };
  };

  const onPointerMove = (event) => {
    const d = drag.current;
    if (!d || readOnly) return;
    const p = point(event);
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    const next = {
      ...scene,
      entities: scene.entities.map((e) => {
        if (e.id !== d.id) return e;
        if (d.mode === "move") return { ...e, x: snap(d.orig.x + dx), y: snap(d.orig.y + dy) };
        return { ...e, w: Math.max(GRID, snap(d.orig.w + dx)), h: Math.max(GRID, snap(d.orig.h + dy)) };
      }),
    };
    onChange(JSON.stringify(next, null, 2) + "\n");
  };

  const onPointerUp = () => {
    if (drag.current && drag.current.base !== text) history.current = [...history.current.slice(-49), drag.current.base];
    drag.current = null;
  };

  const update = (fields) => commit({ ...scene, entities: scene.entities.map((e) => (e.id === selectedId ? { ...e, ...fields } : e)) });
  const updateWorld = (fields) => commit({ ...scene, world: { ...scene.world, ...fields } });
  const updateSettings = (fields) => commit({ ...scene, settings: { ...scene.settings, ...fields } });

  const add = (preset) => {
    const id = preset.role + "_" + Math.random().toString(36).slice(2, 7);
    const canvas = canvasRef.current?.parentElement;
    const x = snap(((canvas?.scrollLeft || 0) + 120) / zoom);
    const y = snap(((canvas?.scrollTop || 0) + 120) / zoom);
    const entity = { id, role: preset.role, x, y, w: preset.w, h: preset.h, color: preset.color };
    if (preset.text) entity.text = preset.text;
    if (preset.patrol) Object.assign(entity, { patrol: preset.patrol, speed: preset.speed });
    if (preset.role === "player" && scene.entities.some((e) => e.role === "player")) return;
    commit({ ...scene, entities: [...scene.entities, entity] });
    setSelectedId(id);
  };

  const remove = useCallback(() => {
    if (!selectedId || !scene) return;
    commit({ ...scene, entities: scene.entities.filter((e) => e.id !== selectedId) });
    setSelectedId(null);
  }, [commit, scene, selectedId]);

  const duplicate = useCallback(() => {
    if (!selected || selected.role === "player") return;
    const id = selected.role + "_" + Math.random().toString(36).slice(2, 7);
    commit({ ...scene, entities: [...scene.entities, { ...selected, id, x: selected.x + 20, y: selected.y + 20 }] });
    setSelectedId(id);
  }, [commit, scene, selected]);

  const undo = useCallback(() => {
    const previous = history.current.pop();
    if (previous !== undefined) onChange(previous);
  }, [onChange]);

  const onKeyDown = (event) => {
    if (readOnly || !scene) return;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === "z") { event.preventDefault(); undo(); return; }
    if (mod && event.key.toLowerCase() === "d") { event.preventDefault(); duplicate(); return; }
    if (!selected) return;
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); remove(); return; }
    const step = event.shiftKey ? 50 : GRID;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[event.key]) {
      event.preventDefault();
      update({ x: selected.x + moves[event.key][0], y: selected.y + moves[event.key][1] });
    }
  };

  if (!scene) {
    return <div className="pf-note pf-note-error"><span>scene.json can't be opened in the visual editor: {parsed.error}. Fix it in the code editor.</span></div>;
  }

  const num = (value) => Number(value) || 0;
  return (
    <div className="st-scene" onKeyDown={onKeyDown} tabIndex={0} aria-label="Visual level editor">
      <div className="st-scene-palette" role="toolbar" aria-label="Add objects">
        {ROLES.map((preset) => (
          <button key={preset.role} type="button" className="st-palette-btn" onClick={() => add(preset)} disabled={readOnly}>
            <span className="st-swatch" style={{ background: preset.color }} aria-hidden="true" />
            {preset.label}
          </button>
        ))}
        <span className="pf-grow" />
        <button type="button" className="pf-btn pf-btn-small" onClick={undo} disabled={readOnly}>Undo</button>
        <label className="st-zoom">Zoom <input type="range" min="0.2" max="1.5" step="0.1" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} /></label>
      </div>
      <div className="st-scene-body">
        <div className="st-scene-canvas">
          <canvas
            ref={canvasRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            style={{ cursor: drag.current ? "grabbing" : "default" }}
          />
        </div>
        <aside className="st-inspector" aria-label="Properties">
          {selected ? (
            <>
              <h3>{ROLES.find((r) => r.role === selected.role)?.label || selected.role}</h3>
              <div className="st-grid2">
                {["x", "y", "w", "h"].map((k) => (
                  <label key={k} className="pf-field"><span>{k.toUpperCase()}</span><input type="number" value={selected[k]} onChange={(e) => update({ [k]: num(e.target.value) })} disabled={readOnly} /></label>
                ))}
              </div>
              <label className="pf-field"><span>Colour</span><input type="color" value={/^#[0-9a-f]{6}$/i.test(selected.color || "") ? selected.color : "#94a3b8"} onChange={(e) => update({ color: e.target.value })} disabled={readOnly} /></label>
              {selected.role === "text" && <label className="pf-field"><span>Text</span><input value={selected.text || ""} maxLength={200} onChange={(e) => update({ text: e.target.value })} disabled={readOnly} /></label>}
              {selected.role !== "text" && <label className="pf-field"><span>Sprite (project image path)</span><input value={selected.sprite || ""} placeholder="images/hero.png" onChange={(e) => update({ sprite: e.target.value })} disabled={readOnly} /></label>}
              {selected.role === "player" && (
                <div className="st-grid2">
                  <label className="pf-field"><span>Speed</span><input type="number" value={selected.speed ?? 260} onChange={(e) => update({ speed: num(e.target.value) })} disabled={readOnly} /></label>
                  <label className="pf-field"><span>Jump</span><input type="number" value={selected.jump ?? 680} onChange={(e) => update({ jump: num(e.target.value) })} disabled={readOnly} /></label>
                </div>
              )}
              {selected.role === "enemy" && (
                <div className="st-grid2">
                  <label className="pf-field"><span>Speed</span><input type="number" value={selected.speed ?? 90} onChange={(e) => update({ speed: num(e.target.value) })} disabled={readOnly} /></label>
                  <label className="pf-field"><span>Patrol distance</span><input type="number" value={selected.patrol ?? 0} onChange={(e) => update({ patrol: num(e.target.value) })} disabled={readOnly} /></label>
                  <label className="pf-field"><span>Patrol direction</span>
                    <select value={selected.axis === "y" ? "y" : "x"} onChange={(e) => update({ axis: e.target.value })} disabled={readOnly}>
                      <option value="x">Left and right</option>
                      <option value="y">Up and down</option>
                    </select>
                  </label>
                  <label className="pf-field"><span>Chase range (top-down)</span><input type="number" min="0" value={selected.chase ?? 0} onChange={(e) => update({ chase: num(e.target.value) })} disabled={readOnly} /></label>
                </div>
              )}
              {selected.role === "decor" && (
                <label className="pf-field"><span>Light radius (polished look; 0 = none)</span><input type="number" min="0" max="1000" value={selected.glow ?? 0} onChange={(e) => update({ glow: num(e.target.value) })} disabled={readOnly} /></label>
              )}
              <div className="pf-row-wrap">
                <button type="button" className="pf-btn pf-btn-small" onClick={duplicate} disabled={readOnly || selected.role === "player"}>Duplicate</button>
                <button type="button" className="pf-btn pf-btn-small pf-btn-danger" onClick={remove} disabled={readOnly}>Delete</button>
              </div>
            </>
          ) : (
            <>
              <h3>Game settings</h3>
              <label className="pf-field"><span>Title</span><input value={scene.settings.title || ""} maxLength={80} onChange={(e) => updateSettings({ title: e.target.value })} disabled={readOnly} /></label>
              <label className="pf-field"><span>Controls</span>
                <select value={scene.settings.controls || "platformer"} onChange={(e) => updateSettings({ controls: e.target.value })} disabled={readOnly}>
                  <option value="platformer">Platformer (run and jump)</option>
                  <option value="topdown">Top-down (move in 4 directions)</option>
                </select>
              </label>
              <div className="st-grid2">
                <label className="pf-field"><span>Lives</span><input type="number" min="1" max="99" value={scene.settings.lives ?? 3} onChange={(e) => updateSettings({ lives: num(e.target.value) })} disabled={readOnly} /></label>
                <label className="pf-field"><span>Gravity</span><input type="number" value={scene.world.gravity ?? 1800} onChange={(e) => updateWorld({ gravity: num(e.target.value) })} disabled={readOnly} /></label>
                <label className="pf-field"><span>World width</span><input type="number" value={scene.world.width} onChange={(e) => updateWorld({ width: Math.max(200, num(e.target.value)) })} disabled={readOnly} /></label>
                <label className="pf-field"><span>World height</span><input type="number" value={scene.world.height} onChange={(e) => updateWorld({ height: Math.max(200, num(e.target.value)) })} disabled={readOnly} /></label>
              </div>
              <label className="pf-field"><span>Background</span><input type="color" value={/^#[0-9a-f]{6}$/i.test(scene.world.background || "") ? scene.world.background : "#0f172a"} onChange={(e) => updateWorld({ background: e.target.value })} disabled={readOnly} /></label>
              <label className="pf-field"><span>Look</span>
                <select value={scene.settings.style === "polished" ? "polished" : "classic"} onChange={(e) => updateSettings({ style: e.target.value })} disabled={readOnly}>
                  <option value="polished">Polished (lighting, effects, title screen)</option>
                  <option value="classic">Classic (flat colours)</option>
                </select>
              </label>
              {scene.settings.style === "polished" && (
                <>
                  <label className="pf-field"><span>Darkness (0 to 0.95)</span><input type="number" min="0" max="0.95" step="0.05" value={scene.settings.lighting ?? 0} onChange={(e) => updateSettings({ lighting: Math.min(0.95, Math.max(0, Number(e.target.value) || 0)) })} disabled={readOnly} /></label>
                  <label className="pf-field"><span>Title screen text</span><input value={scene.settings.intro || ""} maxLength={160} onChange={(e) => updateSettings({ intro: e.target.value })} disabled={readOnly} /></label>
                </>
              )}
              <label className="pf-field"><span>Win message</span><input value={scene.settings.winText || ""} maxLength={80} onChange={(e) => updateSettings({ winText: e.target.value })} disabled={readOnly} /></label>
              <p className="pf-hint">Select an object to edit it. Arrow keys nudge (Shift = bigger steps). Collect every coin, then touch the goal to win.</p>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
