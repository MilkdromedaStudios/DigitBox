import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

// A Schwarzschild black hole, ray traced live on the GPU.
//
// Every pixel traces one light ray backwards from the camera. Rays bend under
// the exact Schwarzschild photon equation (in Binet form, acceleration
// -1.5·h²·r/|r|⁵ with the Schwarzschild radius as the unit), so the shadow,
// the photon ring, the lensed image of the disk's far side arching over the
// hole and the Einstein ring of the starfield all come out of the physics.
// The thin accretion disk runs from the innermost stable orbit (3 rs) outward
// and shines as a blackbody at the Novikov–Thorne temperature profile, shifted
// by relativistic Doppler beaming and gravitational redshift: the side coming
// toward you is brighter and bluer. Its gas turns at Keplerian speed, so the
// inner rings lap the outer ones.
//
// The frame is rendered in HDR, then a mip-chain bloom (13-tap downsample,
// tent upsample) and an ACES filmic tonemap finish it. Quality adapts to the
// device unless a fixed preset is chosen.

const QUALITY = {
  ultra: { scale: 1, steps: 420, label: "Ultra" },
  high: { scale: 0.75, steps: 280, label: "High" },
  eco: { scale: 0.5, steps: 170, label: "Eco" },
};
const AUTO_LADDER = ["ultra", "high", "eco"];
const MODES = ["auto", "ultra", "high", "eco"];
const MODE_KEY = "dbx-blackhole-quality";

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const SCENE = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform int uSteps;
uniform float uShift;
uniform float uPulse;
uniform vec3 uPulseCol;

const float RIN = 3.0;      // innermost stable circular orbit, in rs
const float ROUT = 15.0;
const float TPEAK = 5600.0; // peak disk temperature, kelvin
const float SPIN = 9.0;     // speeds the Keplerian clock up to watchable

float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 hash33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
  return s;
}

// Planck's law at three wavelengths (micrometres), normalised to the
// brightest channel: the colour of a blackbody at temperature T.
vec3 blackbody(float T) {
  vec3 lam = vec3(0.610, 0.549, 0.468);
  vec3 b = 1.0 / (pow(lam, vec3(5.0)) * (exp(1.4388e4 / (lam * max(T, 400.0))) - 1.0));
  return b / max(max(b.r, b.g), max(b.b, 1e-30));
}

float gPulseGain = 0.0;

// Emission and opacity where a ray crosses the disk plane.
vec4 disk(vec3 p, vec3 dir) {
  float r = length(p.xz);
  if (r < RIN || r > ROUT) return vec4(0.0);
  float phi = atan(p.z, p.x);
  float omega = 0.70710678 / pow(r, 1.5);             // Keplerian, M = rs/2
  float a = phi - omega * uTime * SPIN;
  vec3 q = vec3(cos(a), sin(a), 0.0);
  float n1 = fbm(vec3(q.xy * 2.2, r * 1.15));
  float n2 = fbm(vec3(q.xy * 5.5, r * 3.6 + 11.0));
  float n3 = noise(vec3(q.xy * 14.0, r * 9.0 + 3.0));
  float dens = smoothstep(0.22, 0.95, n1 * 0.75 + n2 * 0.45 + n3 * 0.12);
  float edge = smoothstep(RIN, RIN + 0.35, r) * (1.0 - smoothstep(ROUT * 0.45, ROUT, r));
  dens *= edge;

  float x = RIN / r;
  float f = pow(x, 0.75) * pow(max(1.0 - sqrt(x), 0.0), 0.25) / 0.4878; // peaks at 1
  float T = TPEAK * f;

  float beta = sqrt(0.5 / r);
  vec3 vdir = normalize(vec3(-p.z, 0.0, p.x));
  float gamma = inversesqrt(1.0 - beta * beta);
  float dop = 1.0 / (gamma * (1.0 + beta * dot(vdir, dir)));
  float g = dop * sqrt(max(1.0 - 1.5 / r, 0.02));

  vec3 col = blackbody(T * g) * pow(g, 3.0) * pow(f, 2.2) * 0.62;
  col *= 0.55 + 0.9 * dens;
  col += uPulseCol * gPulseGain * dens * f * 1.6;
  return vec4(col, clamp(dens * 1.15, 0.0, 0.97));
}

vec3 stars(vec3 d) {
  vec3 c = vec3(0.0);
  for (int l = 0; l < 3; l++) {
    float scale = l == 0 ? 55.0 : (l == 1 ? 130.0 : 290.0);
    vec3 p = d * scale;
    vec3 id = floor(p);
    vec3 h = hash33(id);
    if (h.x > (l == 0 ? 0.68 : 0.8)) {
      vec3 center = id + 0.5 + (hash33(id + 17.0) - 0.5) * 0.7;
      float dist = length(p - center);
      float mag = pow(hash13(id + 5.0), 5.0) * (l == 0 ? 9.0 : 4.0);
      vec3 tint = mix(vec3(0.62, 0.74, 1.0), vec3(1.0, 0.82, 0.62), h.y);
      c += tint * mag * exp(-dist * dist * (l == 0 ? 70.0 : 45.0));
    }
  }
  return c;
}

// The sky behind the hole: stars, a faint galactic band, and nebulae tinted
// cyan on the Aerospace side and violet on the Quasoria side.
vec3 sky(vec3 d) {
  vec3 c = stars(d);
  float band = exp(-pow(dot(d, normalize(vec3(0.25, 1.0, 0.4))), 2.0) * 9.0);
  float neb = fbm(d * 2.6 + 4.0);
  float neb2 = fbm(d * 6.0 - 2.0);
  vec3 tint = mix(vec3(0.18, 0.62, 1.0), vec3(0.62, 0.36, 1.0), smoothstep(-0.55, 0.55, d.x));
  c += tint * pow(neb, 3.0) * 0.55 * (0.35 + band);
  c += vec3(0.9, 0.75, 0.62) * band * pow(neb2, 2.5) * 0.22;
  return c;
}

void main() {
  vec2 frag = vUv * uRes;
  float m = min(uRes.x, uRes.y);
  vec2 uv = (frag - 0.5 * uRes) / m;
  uv.y -= uShift;

  // A gravitational-wave ripple that rolls outward after each vote.
  if (uPulse < 4.0) {
    float pr = length(uv);
    float front = uPulse * 0.85;
    float w = sin((pr - front) * 46.0) * exp(-uPulse * 1.3) * exp(-pow(pr - front, 2.0) * 22.0);
    uv += (pr > 1e-4 ? uv / pr : vec2(0.0)) * w * 0.018;
    gPulseGain = exp(-uPulse * 1.6);
  }

  vec3 dir = normalize(uCamRot * vec3(uv * 0.78, 1.0));
  vec3 pos = uCamPos;
  vec3 vel = dir;
  vec3 hv = cross(pos, vel);
  float h2 = dot(hv, hv);

  vec3 col = vec3(0.0);
  float trans = 1.0;
  bool escaped = false;
  for (int i = 0; i < 600; i++) {
    if (i >= uSteps) break;
    float r2 = dot(pos, pos);
    float r = sqrt(r2);
    float dt = clamp(0.075 * (r - 0.85), 0.012, 0.8);
    vec3 prev = pos;
    vel += -1.5 * h2 * pos / (r2 * r2 * r) * dt;
    pos += vel * dt;
    if (prev.y * pos.y < 0.0) {
      vec3 p = mix(prev, pos, prev.y / (prev.y - pos.y));
      vec4 e = disk(p, normalize(vel));
      col += trans * e.rgb * e.a;
      trans *= 1.0 - e.a;
      if (trans < 0.01) break;
    }
    if (r2 < 1.0) break;                                   // through the horizon
    if (r2 > 1600.0 && dot(pos, vel) > 0.0) { escaped = true; break; }
  }
  if (escaped) col += trans * sky(normalize(vel));
  outColor = vec4(col, 1.0);
}`;

const DOWN = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform int uFirst;
vec3 s(vec2 o) { return texture(uTex, vUv + o * uTexel).rgb; }
void main() {
  vec3 c = s(vec2(0)) * 0.125
    + (s(vec2(-2, 2)) + s(vec2(2, 2)) + s(vec2(-2, -2)) + s(vec2(2, -2))) * 0.03125
    + (s(vec2(0, 2)) + s(vec2(-2, 0)) + s(vec2(2, 0)) + s(vec2(0, -2))) * 0.0625
    + (s(vec2(-1, 1)) + s(vec2(1, 1)) + s(vec2(-1, -1)) + s(vec2(1, -1))) * 0.125;
  if (uFirst == 1) {
    c = min(c, vec3(60.0));
    float l = max(c.r, max(c.g, c.b));
    c *= max(l - 0.8, 0.0) / max(l, 1e-4);
  }
  outColor = vec4(c, 1.0);
}`;

const UP = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
vec3 s(vec2 o) { return texture(uTex, vUv + o * uTexel).rgb; }
void main() {
  vec3 c = s(vec2(0)) * 4.0
    + (s(vec2(0, 1)) + s(vec2(-1, 0)) + s(vec2(1, 0)) + s(vec2(0, -1))) * 2.0
    + s(vec2(-1, 1)) + s(vec2(1, 1)) + s(vec2(-1, -1)) + s(vec2(1, -1));
  outColor = vec4(c / 16.0, 1.0);
}`;

const COMPOSITE = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomOn;
uniform float uTime;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
void main() {
  vec2 d = vUv - 0.5;
  vec3 c;
  c.r = texture(uScene, vUv - d * 0.0035).r;
  c.g = texture(uScene, vUv).g;
  c.b = texture(uScene, vUv + d * 0.0035).b;
  c += texture(uBloom, vUv).rgb * 0.32 * uBloomOn;
  c *= 0.95;
  c = aces(c);
  c *= 1.0 - dot(d, d) * 0.85;
  c = pow(c, vec3(1.0 / 2.2));
  c += (hash(gl_FragCoord.xy) - 0.5) * (2.0 / 255.0);
  outColor = vec4(c, 1.0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(log || "shader compile failed");
  }
  return sh;
}

function program(gl, fragSrc) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fragSrc));
  gl.bindAttribLocation(p, 0, "aPos");
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "link failed");
  const uniforms = {};
  const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(p, i).name;
    uniforms[name] = gl.getUniformLocation(p, name);
  }
  return { p, u: uniforms };
}

function target(gl, w, h, format) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, format.internal, w, h, 0, gl.RGBA, format.type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fb, w, h };
}

// Camera basis as a column-major mat3: right, up, forward.
function lookAt(eye, at) {
  const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const f = norm([at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]]);
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  return new Float32Array([...r, ...u, ...f]);
}

// anchor: where the hole sits, as a fraction of the viewport height from the top.
const BlackHole = forwardRef(function BlackHole({ anchor = 0.32, onStats }, ref) {
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const [failed, setFailed] = useState(false);

  useImperativeHandle(ref, () => ({
    pulse(color) { engineRef.current && engineRef.current.pulse(color); },
    setMode(mode) { engineRef.current && engineRef.current.setMode(mode); },
  }), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas && canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
    if (!gl) { setFailed(true); return undefined; }

    let progs;
    try {
      progs = { scene: program(gl, SCENE), down: program(gl, DOWN), up: program(gl, UP), comp: program(gl, COMPOSITE) };
    } catch (err) {
      if (typeof console !== "undefined") console.warn("Black hole shader:", err.message);
      setFailed(true);
      return undefined;
    }

    const floatOk = Boolean(gl.getExtension("EXT_color_buffer_float"));
    const format = floatOk ? { internal: gl.RGBA16F, type: gl.HALF_FLOAT } : { internal: gl.RGBA8, type: gl.UNSIGNED_BYTE };

    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let mode = "auto";
    try { if (MODES.includes(localStorage.getItem(MODE_KEY))) mode = localStorage.getItem(MODE_KEY); } catch (_) {}
    let autoLevel = 0;
    const preset = () => QUALITY[mode === "auto" ? AUTO_LADDER[autoLevel] : mode];

    let scene = null;
    let mips = [];
    let width = 0;
    let height = 0;
    let lost = false;

    function release() {
      if (scene) { gl.deleteTexture(scene.tex); gl.deleteFramebuffer(scene.fb); }
      for (const m of mips) { gl.deleteTexture(m.tex); gl.deleteFramebuffer(m.fb); }
      scene = null;
      mips = [];
    }

    function resize() {
      const main = canvas.closest(".hub-main");
      const left = main ? Math.max(0, main.getBoundingClientRect().left) : 0;
      canvas.style.left = left + "px";
      const cssW = Math.max(1, window.innerWidth - left);
      const cssH = Math.max(1, window.innerHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const s = preset().scale;
      const w = Math.max(2, Math.round(cssW * dpr * s));
      const h = Math.max(2, Math.round(cssH * dpr * s));
      if (w === width && h === height && scene) return;
      width = w;
      height = h;
      canvas.width = w;
      canvas.height = h;
      release();
      scene = target(gl, w, h, format);
      let mw = w >> 1;
      let mh = h >> 1;
      for (let i = 0; i < 6 && mw >= 8 && mh >= 8; i++) {
        mips.push(target(gl, mw, mh, format));
        mw >>= 1;
        mh >>= 1;
      }
    }

    let pulseStart = -100;
    let pulseColor = [0.4, 0.8, 1];
    const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
    const start = performance.now();
    let raf = 0;
    let frames = 0;
    let acc = 0;
    let last = start;
    let statsAt = start;
    let statFrames = 0;
    let slow = 0;

    function draw(now) {
      const t = reduceMotion ? 42 : (now - start) / 1000;
      const q = preset();
      pointer.sx += (pointer.x - pointer.sx) * 0.04;
      pointer.sy += (pointer.y - pointer.sy) * 0.04;
      const scroll = Math.min(1, (window.scrollY || 0) / Math.max(1, window.innerHeight));
      const az = 0.32 * Math.sin(t * 0.021) + pointer.sx * 0.28;
      const el = 0.105 + 0.035 * Math.sin(t * 0.037) - pointer.sy * 0.06 + scroll * 0.16;
      const dist = 24 - scroll * 3;
      const eye = [dist * Math.cos(el) * Math.sin(az), dist * Math.sin(el), dist * Math.cos(el) * Math.cos(az)];
      const rot = lookAt(eye, [0, 0, 0]);

      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb);
      gl.viewport(0, 0, scene.w, scene.h);
      gl.useProgram(progs.scene.p);
      const u = progs.scene.u;
      gl.uniform2f(u.uRes, scene.w, scene.h);
      gl.uniform1f(u.uTime, t);
      gl.uniform3f(u.uCamPos, eye[0], eye[1], eye[2]);
      gl.uniformMatrix3fv(u.uCamRot, false, rot);
      gl.uniform1i(u.uSteps, q.steps);
      gl.uniform1f(u.uShift, ((0.5 - anchor) * scene.h) / Math.min(scene.w, scene.h));
      gl.uniform1f(u.uPulse, reduceMotion ? 99 : (now - pulseStart) / 1000);
      gl.uniform3f(u.uPulseCol, pulseColor[0], pulseColor[1], pulseColor[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Bloom: downsample the HDR frame through the mip chain…
      gl.useProgram(progs.down.p);
      let src = scene;
      mips.forEach((m, i) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, m.fb);
        gl.viewport(0, 0, m.w, m.h);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform1i(progs.down.u.uTex, 0);
        gl.uniform2f(progs.down.u.uTexel, 1 / src.w, 1 / src.h);
        gl.uniform1i(progs.down.u.uFirst, i === 0 ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        src = m;
      });
      // …then add it back up, each level onto the next larger one.
      gl.useProgram(progs.up.p);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = mips.length - 1; i > 0; i--) {
        const from = mips[i];
        const to = mips[i - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
        gl.viewport(0, 0, to.w, to.h);
        gl.bindTexture(gl.TEXTURE_2D, from.tex);
        gl.uniform1i(progs.up.u.uTex, 0);
        gl.uniform2f(progs.up.u.uTexel, 1 / from.w, 1 / from.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.disable(gl.BLEND);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      gl.useProgram(progs.comp.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, scene.tex);
      gl.uniform1i(progs.comp.u.uScene, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, mips.length ? mips[0].tex : scene.tex);
      gl.uniform1i(progs.comp.u.uBloom, 1);
      gl.uniform1f(progs.comp.u.uBloomOn, mips.length ? 1 : 0);
      gl.uniform1f(progs.comp.u.uTime, t % 100);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.activeTexture(gl.TEXTURE0);
    }

    function frame(now) {
      raf = 0;
      if (lost) return;
      draw(now);
      const dt = now - last;
      last = now;
      frames += 1;
      statFrames += 1;
      if (frames > 20 && dt < 500) {
        acc = acc * 0.9 + dt * 0.1;
        // Under ~30 fps for a while: step the auto quality down a notch.
        if (mode === "auto" && acc > 33 && autoLevel < AUTO_LADDER.length - 1) {
          slow += 1;
          if (slow > 45) { autoLevel += 1; slow = 0; frames = 0; acc = 0; resize(); }
        } else slow = 0;
      }
      if (now - statsAt > 1000) {
        if (onStats) onStats({ fps: Math.round((statFrames * 1000) / (now - statsAt)), width, height, steps: preset().steps, quality: preset().label, mode });
        statsAt = now;
        statFrames = 0;
      }
      if (!reduceMotion && !document.hidden) raf = requestAnimationFrame(frame);
    }

    function kick() { if (!raf && !lost) raf = requestAnimationFrame(frame); }

    const onResize = () => { resize(); kick(); };
    const onVisible = () => { if (!document.hidden) { last = performance.now(); kick(); } };
    const onPointer = (e) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    const onScroll = () => { if (reduceMotion) kick(); };
    const onLost = (e) => { e.preventDefault(); lost = true; if (raf) cancelAnimationFrame(raf); raf = 0; setFailed(true); };

    engineRef.current = {
      pulse(color) {
        pulseStart = performance.now();
        if (color) pulseColor = color;
        kick();
      },
      setMode(next) {
        if (!MODES.includes(next)) return;
        mode = next;
        autoLevel = 0;
        frames = 0;
        acc = 0;
        try { localStorage.setItem(MODE_KEY, next); } catch (_) {}
        resize();
        statsAt = performance.now();
        statFrames = 0;
        if (onStats) onStats({ fps: 0, width, height, steps: preset().steps, quality: preset().label, mode });
        kick();
      },
    };

    resize();
    const main = canvas.closest(".hub-main");
    const observer = typeof ResizeObserver === "function" && main ? new ResizeObserver(onResize) : null;
    if (observer) observer.observe(main);
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisible);
    canvas.addEventListener("webglcontextlost", onLost);
    kick();
    if (onStats) onStats({ fps: 0, width, height, steps: preset().steps, quality: preset().label, mode });

    return () => {
      if (raf) cancelAnimationFrame(raf);
      if (observer) observer.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisible);
      canvas.removeEventListener("webglcontextlost", onLost);
      engineRef.current = null;
      if (!lost) {
        release();
        gl.deleteBuffer(vbo);
        for (const k of Object.keys(progs)) gl.deleteProgram(progs[k].p);
      }
    };
  }, [anchor, onStats]);

  return (
    <div className={"blackhole" + (failed ? " is-fallback" : "")} aria-hidden="true">
      {!failed && <canvas ref={canvasRef} className="blackhole-canvas" />}
    </div>
  );
});

export const BLACKHOLE_MODES = MODES;
export const BLACKHOLE_QUALITY = QUALITY;
export default BlackHole;
