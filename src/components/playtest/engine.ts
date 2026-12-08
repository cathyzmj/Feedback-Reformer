// The 3D level (three.js). Plain TypeScript, no React: the page creates it with
// createGame(canvas, opts) and reads telemetry back through callbacks.
// Art: soft sky, white stone with gold trim, wooden crate. All shapes are
// built in code, no imported assets.

import * as THREE from "three";
import {
  BRIDGE,
  BRIDGE_DOWN_Y,
  CRATE_START,
  DAIS,
  DECOR,
  ISLAND,
  PILLARS,
  PLATE,
  PLAYER_R,
  PLAZA,
  RAMP,
  SOLIDS,
  SPAWN,
  STAR,
  STEP_UP,
  WORLD_D,
  WORLD_W,
  floorAt,
  dist,
  type Box,
} from "@/lib/playtest/level";
import type { EventType, GameEvent, Sample, Variant } from "@/lib/playtest/types";

export interface GameOptions {
  variant: Variant;
  onEvent?: (e: GameEvent) => void;
  onFinish?: () => void; // star collected
  /** Replay a recorded run instead of reading the keyboard (the simulated player on the home screen). */
  replay?: { samples: Sample[]; events: GameEvent[] };
}

export interface GameHandle {
  dispose(): void;
  samples(): Sample[];
  events(): GameEvent[];
  elapsedMs(): number;
  /** Stop recording. "timeout" = the demo clock ran out, which is not the player giving up. */
  quit(reason?: "quit" | "timeout"): void;
  /** On-screen controls (phones): hold or release a key, e.g. "w", " " or "q". */
  press(key: string, down: boolean): void;
}

const SPEED = 3.5;
const GRAVITY = 14;
const JUMP_V = 5.4;
const SAMPLE_MS = 100;
const r2 = (n: number) => Math.round(n * 100) / 100;

const COLORS = {
  sky: "#cfe2f3",
  fog: "#dcebf7",
  stone: "#f4f0e9",
  stoneSide: "#e3dbcd",
  stoneDeep: "#d6cdbd",
  tileLine: "#e2d9c9",
  gold: "#caa24a",
  plate: "#ddd4c4",
  plateOn: "#8fe3c8",
  glow: "#7fe3ff",
  star: "#f5c451",
  coat: "#dff3e2",
  skin: "#fde3d3",
  hair: "#f4a7c8",
};

function crateTexture(variant: Variant) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  // A: pale stone-like crate that blends into the scenery. B: warm wood.
  const [base, line] = variant === "A" ? ["#e6dfd2", "#d3cabb"] : ["#b58553", "#7a5230"];
  g.fillStyle = base;
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = line;
  g.lineWidth = 10;
  g.strokeRect(5, 5, 118, 118);
  g.lineWidth = 7;
  for (const x of [43, 85]) {
    g.beginPath();
    g.moveTo(x, 10);
    g.lineTo(x, 118);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(10, 64);
  g.lineTo(118, 64);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function starShape() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.5 : 0.22;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

export function createGame(canvas: HTMLCanvasElement, opts: GameOptions): GameHandle {
  const { variant } = opts;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.sky);
  scene.fog = new THREE.Fog(COLORS.fog, 22, 55);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);

  scene.add(new THREE.HemisphereLight("#ffffff", "#cfc6b6", 1.5));
  const sun = new THREE.DirectionalLight("#fff3df", 2.4);
  sun.position.set(4, 16, 10);
  sun.target.position.set(10, 0, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
  scene.add(sun, sun.target);

  const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
  const goldLine = new THREE.LineBasicMaterial({ color: COLORS.gold });
  const disposables: { dispose(): void }[] = [goldLine];

  function addBlock(w: number, h: number, d: number, x: number, y: number, z: number, color = COLORS.stone, trim = true) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, mat(color));
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    if (trim) {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), goldLine);
      mesh.add(edges);
    }
    disposables.push(geo);
    return mesh;
  }

  // Floating stone platforms: plaza (left) and island (right)
  const slab = (r: { x0: number; x1: number; z0: number; z1: number }) => {
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    addBlock(w, 1, d, r.x0 + w / 2, -0.5, r.z0 + d / 2);
    addBlock(w - 1.2, 2.5, d - 1.2, r.x0 + w / 2, -2.2, r.z0 + d / 2, COLORS.stoneDeep, false);
    // tile lines
    const pts: number[] = [];
    for (let x = Math.ceil(r.x0) + 1; x < r.x1; x++) pts.push(x, 0.005, r.z0, x, 0.005, r.z1);
    for (let z = Math.ceil(r.z0) + 1; z < r.z1; z++) pts.push(r.x0, 0.005, z, r.x1, 0.005, z);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const m = new THREE.LineBasicMaterial({ color: COLORS.tileLine });
    scene.add(new THREE.LineSegments(g, m));
    disposables.push(g, m);
  };
  slab(PLAZA);
  slab(ISLAND);

  // Back terrace and steps (scenery only, out of reach)
  addBlock(WORLD_W - 6, 1.4, 1.6, 7, 0.7, -0.8);
  addBlock(4, 2.4, 1.2, 6, 1.2, -2.2);
  // Distant floating ruins
  const ruins = [
    [-6, 2, -8, 2.5],
    [26, 4, -6, 3],
    [24, -3, 18, 2],
    [-8, -2, 16, 3.5],
    [10, 7, -14, 2],
    [32, 1, 6, 2.5],
  ];
  for (const [x, y, z, s] of ruins) addBlock(s, s * 1.6, s, x, y, z, COLORS.stoneSide);

  // Pillars and decor blocks (solid)
  const pillarGeo = new THREE.CylinderGeometry(0.33, 0.38, 3, 20);
  disposables.push(pillarGeo);
  for (const p of PILLARS) {
    const m = new THREE.Mesh(pillarGeo, mat(COLORS.stone));
    m.position.set((p.x0 + p.x1) / 2, 1.5, (p.z0 + p.z1) / 2);
    m.castShadow = true;
    scene.add(m);
  }
  for (const d of DECOR) addBlock(1, 1, 1, (d.x0 + d.x1) / 2, 0.5, (d.z0 + d.z1) / 2, COLORS.stoneSide);

  // Dais with the star (+ ramp in B)
  addBlock(DAIS.x1 - DAIS.x0, DAIS.top, DAIS.z1 - DAIS.z0, (DAIS.x0 + DAIS.x1) / 2, DAIS.top / 2, (DAIS.z0 + DAIS.z1) / 2);
  if (variant === "B") {
    const len = Math.hypot(RAMP.x1 - RAMP.x0, DAIS.top);
    const ramp = addBlock(len, 0.08, RAMP.z1 - RAMP.z0, (RAMP.x0 + RAMP.x1) / 2, DAIS.top / 2, (RAMP.z0 + RAMP.z1) / 2);
    ramp.rotation.z = Math.atan2(DAIS.top, RAMP.x1 - RAMP.x0);
  }
  const starGeo = new THREE.ExtrudeGeometry(starShape(), { depth: 0.14, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03 });
  starGeo.center();
  const star = new THREE.Mesh(starGeo, mat(COLORS.star, { emissive: "#f5a623", emissiveIntensity: 0.55, metalness: 0.3, roughness: 0.4 }));
  star.position.set(STAR.x, STAR.y, STAR.z);
  star.castShadow = true;
  scene.add(star);
  disposables.push(starGeo);

  // Pressure plate
  const plateGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.06, 32);
  const plateMat = mat(COLORS.plate);
  const plate = new THREE.Mesh(plateGeo, plateMat);
  plate.position.set(PLATE.x, 0.03, PLATE.z);
  plate.receiveShadow = true;
  scene.add(plate);
  const ringGeo = new THREE.TorusGeometry(0.62, 0.03, 8, 40);
  const ring = new THREE.Mesh(ringGeo, mat(COLORS.gold, { metalness: 0.4 }));
  ring.rotation.x = Math.PI / 2;
  ring.position.set(PLATE.x, 0.02, PLATE.z);
  scene.add(ring);
  disposables.push(plateGeo, ringGeo);

  // Bridge (rises when the plate is pressed)
  const bridge = addBlock(BRIDGE.x1 - BRIDGE.x0, 0.5, BRIDGE.z1 - BRIDGE.z0, (BRIDGE.x0 + BRIDGE.x1) / 2, BRIDGE_DOWN_Y - 0.25, (BRIDGE.z0 + BRIDGE.z1) / 2);

  // Glow line plate -> bridge (B only, appears when the plate is pressed)
  let glow: THREE.Mesh | null = null;
  if (variant === "B") {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(PLATE.x, 0.08, PLATE.z),
      new THREE.Vector3(11, 0.25, 7.5),
      new THREE.Vector3(BRIDGE.x0 + 1.5, 0.35, 7.5),
    ]);
    const g = new THREE.TubeGeometry(curve, 30, 0.05, 8);
    glow = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: COLORS.glow, transparent: true, opacity: 0 }));
    scene.add(glow);
    disposables.push(g);
  }

  // Crate
  const crateTex = crateTexture(variant);
  const crateGeo = new THREE.BoxGeometry(1, 1, 1);
  const crate = new THREE.Mesh(crateGeo, mat("#ffffff", { map: crateTex }));
  crate.castShadow = crate.receiveShadow = true;
  scene.add(crate);
  disposables.push(crateTex, crateGeo);
  let rim: THREE.Mesh | null = null;
  if (variant === "B") {
    const g = new THREE.BoxGeometry(1.12, 1.12, 1.12);
    rim = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: "#ffd77a", transparent: true, opacity: 0.35, side: THREE.BackSide }));
    crate.add(rim);
    disposables.push(g);
  }

  // Player: a small chibi figure (original design)
  const player = new THREE.Group();
  const parts: [THREE.BufferGeometry, string, [number, number, number]][] = [
    [new THREE.CapsuleGeometry(0.22, 0.42, 6, 12), COLORS.coat, [0, 0.45, 0]],
    [new THREE.SphereGeometry(0.24, 20, 16), COLORS.skin, [0, 1.0, 0]],
    [new THREE.SphereGeometry(0.27, 20, 16), COLORS.hair, [0, 1.07, -0.05]],
    [new THREE.SphereGeometry(0.12, 12, 10), COLORS.hair, [-0.26, 1.12, -0.05]],
    [new THREE.SphereGeometry(0.12, 12, 10), COLORS.hair, [0.26, 1.12, -0.05]],
  ];
  for (const [geo, color, pos] of parts) {
    const m = new THREE.Mesh(geo, mat(color));
    m.position.set(...pos);
    m.castShadow = true;
    player.add(m);
    disposables.push(geo);
  }
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), mat("#4a3a3a"));
  face.position.set(0, 1.0, 0.23);
  player.add(face);
  scene.add(player);

  // ---------------- state ----------------
  const st = {
    x: SPAWN.x,
    z: SPAWN.z,
    y: 0,
    vy: 0,
    grounded: true,
    yaw: SPAWN.yaw,
    facing: Math.PI,
    cx: CRATE_START.x,
    cz: CRATE_START.z,
    locked: false,
    bridgeY: BRIDGE_DOWN_Y,
    start: performance.now(),
    lastSample: -Infinity,
    finished: false,
    fired: new Set<EventType>(),
  };
  const samples: Sample[] = [];
  const events: GameEvent[] = [];
  const keys = new Set<string>();
  const now = () => Math.round(performance.now() - st.start);

  function emit(type: EventType, once = true) {
    if (once && st.fired.has(type)) return;
    st.fired.add(type);
    const e = { t: now(), type, x: r2(st.x), z: r2(st.z) };
    events.push(e);
    opts.onEvent?.(e);
  }
  emit("start");
  // Testing aid: /playtest?debug exposes live state as window.__game
  if (location.search.includes("debug")) (window as unknown as { __game: typeof st }).__game = st;

  // ---------------- collision helpers ----------------
  const crateBox = (): Box => ({ x0: st.cx - 0.5, x1: st.cx + 0.5, z0: st.cz - 0.5, z1: st.cz + 0.5, top: 1, kind: "decor" });
  const hits = (x: number, z: number, b: Box, r = PLAYER_R) => {
    const qx = Math.max(b.x0, Math.min(x, b.x1));
    const qz = Math.max(b.z0, Math.min(z, b.z1));
    return (x - qx) ** 2 + (z - qz) ** 2 < r * r;
  };
  const blocks = (b: Box) => b.top - st.y > STEP_UP + 0.01;
  const boxesOverlap = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;

  /** Move along one axis; returns true if the crate was pushed. */
  function moveAxis(axis: "x" | "z", delta: number): boolean {
    if (!delta) return false;
    const nx = axis === "x" ? st.x + delta : st.x;
    const nz = axis === "z" ? st.z + delta : st.z;
    for (const b of SOLIDS) if (blocks(b) && hits(nx, nz, b)) return false;
    let pushed = false;
    const cb = crateBox();
    if (blocks(cb) && hits(nx, nz, cb)) {
      if (st.locked) return false;
      const moved: Box = { ...cb };
      if (axis === "x") Object.assign(moved, { x0: cb.x0 + delta, x1: cb.x1 + delta });
      else Object.assign(moved, { z0: cb.z0 + delta, z1: cb.z1 + delta });
      const inPlaza = moved.x0 >= PLAZA.x0 && moved.x1 <= PLAZA.x1 && moved.z0 >= PLAZA.z0 && moved.z1 <= PLAZA.z1;
      if (!inPlaza || SOLIDS.some((b) => boxesOverlap(moved, b))) return false;
      if (axis === "x") st.cx += delta;
      else st.cz += delta;
      pushed = true;
      emit("push_start");
      if (dist(st.cx, st.cz, PLATE.x, PLATE.z) < 0.6) {
        st.cx = PLATE.x;
        st.cz = PLATE.z;
        st.locked = true;
        plateMat.color.set(COLORS.plateOn);
        emit("plate_on");
      }
    }
    st.x = Math.max(PLAYER_R, Math.min(WORLD_W - 0.5, nx));
    st.z = Math.max(PLAYER_R, Math.min(WORLD_D - PLAYER_R, nz));
    return pushed;
  }

  function groundHeight(): number | null {
    let g = floorAt(st.x, st.z, variant, st.bridgeY);
    for (const b of [...SOLIDS, crateBox()]) {
      if (hits(st.x, st.z, b, PLAYER_R * 0.6) && st.y >= b.top - STEP_UP - 0.01) g = Math.max(g ?? -Infinity, b.top);
    }
    return g;
  }

  // ---------------- input ----------------
  const onKey = (down: boolean) => (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", " ", "q", "e", "f"].includes(k)) e.preventDefault();
    if (down && !keys.has(k)) {
      if (k === "f") emit("interact_miss", false); // nothing here needs F: pushing is walking into things
      if (k === " " && st.grounded) {
        st.vy = JUMP_V;
        st.grounded = false;
      }
    }
    if (down) keys.add(k);
    else keys.delete(k);
  };
  const kd = onKey(true);
  const ku = onKey(false);
  let dragging = false;
  const pd = () => (dragging = true);
  const pu = () => (dragging = false);
  const pm = (e: PointerEvent) => {
    // A page turned sideways on an upright phone: the player's left-right is the screen's up-down
    const turned = window.matchMedia("(pointer: coarse) and (orientation: portrait)").matches;
    if (dragging) st.yaw += (turned ? e.movementY : e.movementX) * 0.006;
  };
  const rp = opts.replay;
  if (!rp) {
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    canvas.addEventListener("pointerdown", pd);
    window.addEventListener("pointerup", pu);
    window.addEventListener("pointermove", pm);
  }

  let rpNext = 0;
  /** Replay: put the player and crate where the recording says they were at t. */
  function replayTo(t: number) {
    const sm = rp!.samples;
    if (!sm.length) return;
    let lo = 0;
    let hi = sm.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (sm[mid][0] <= t) lo = mid;
      else hi = mid - 1;
    }
    const a = sm[lo];
    const b = sm[Math.min(lo + 1, sm.length - 1)];
    const f = b[0] > a[0] ? Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))) : 0;
    const jump = Math.hypot(b[1] - a[1], b[2] - a[2]) > 1.5;
    const lerp = (k: number) => (jump ? a[k] : a[k] + (b[k] - a[k]) * f);
    const nx = lerp(1);
    const nz = lerp(2);
    if (Math.hypot(nx - st.x, nz - st.z) > 0.005 && !jump) st.facing = Math.atan2(nx - st.x, nz - st.z);
    Object.assign(st, { x: nx, z: nz, y: lerp(3), yaw: lerp(4), cx: lerp(6), cz: lerp(7) });
    while (rpNext < rp!.events.length && rp!.events[rpNext].t <= t) {
      const e = rp!.events[rpNext++];
      if (e.type === "plate_on" && !st.locked) {
        st.locked = true;
        st.cx = PLATE.x;
        st.cz = PLATE.z;
        plateMat.color.set(COLORS.plateOn);
      }
      if (e.type !== "start") emit(e.type, e.type !== "fall" && e.type !== "interact_miss");
      if (e.type === "star" || e.type === "quit" || e.type === "timeout") st.finished = true;
    }
  }

  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  // ---------------- loop ----------------
  let raf = 0;
  let last = performance.now();
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();

  function frame() {
    raf = requestAnimationFrame(frame);
    const t = performance.now();
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;

    if (rp) {
      if (!st.finished) replayTo(now());
    } else if (!st.finished) {
      if (keys.has("q")) st.yaw -= 1.8 * dt;
      if (keys.has("e")) st.yaw += 1.8 * dt;
      const fwd = (keys.has("w") || keys.has("arrowup") ? 1 : 0) - (keys.has("s") || keys.has("arrowdown") ? 1 : 0);
      const side = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0);
      let mx = Math.sin(st.yaw) * fwd + Math.cos(st.yaw) * side;
      let mz = -Math.cos(st.yaw) * fwd + Math.sin(st.yaw) * side;
      const len = Math.hypot(mx, mz);
      const moving = len > 0;
      if (moving) {
        mx = (mx / len) * SPEED * dt;
        mz = (mz / len) * SPEED * dt;
        // pushing is slower
        const p1 = moveAxis("x", mx);
        const p2 = moveAxis("z", mz);
        if (p1 || p2) {
          st.x -= mx * 0.35 * (p1 ? 1 : 0);
          st.cx -= mx * 0.35 * (p1 && !st.locked ? 1 : 0);
          st.z -= mz * 0.35 * (p2 ? 1 : 0);
          st.cz -= mz * 0.35 * (p2 && !st.locked ? 1 : 0);
        }
        st.facing = Math.atan2(mx, mz);
      }

      // vertical
      const g = groundHeight();
      st.vy -= GRAVITY * dt;
      st.y += st.vy * dt;
      if (g !== null && st.y <= g && st.y > g - 0.6) {
        st.y = g;
        st.vy = 0;
        st.grounded = true;
      } else if (g === null || st.y > g) st.grounded = false;
      if (st.y < -7) {
        emit("fall", false);
        Object.assign(st, { x: SPAWN.x, z: SPAWN.z, y: 0, vy: 0 });
      }

      // progress events
      if (dist(st.x, st.z, st.cx, st.cz) <= 2.5) emit("crate_found");
      if (st.x >= ISLAND.x0 && st.grounded) emit("island_reached");
      if (dist(st.x, st.z, STAR.x, STAR.z) < 0.8 && st.y >= DAIS.top - 0.05) {
        emit("star");
        st.finished = true;
        opts.onFinish?.();
      }

      // telemetry
      const tn = now();
      if (tn - st.lastSample >= SAMPLE_MS) {
        st.lastSample = tn;
        samples.push([tn, r2(st.x), r2(st.z), r2(st.y), r2(st.yaw), moving ? 1 : 0, r2(st.cx), r2(st.cz)]);
      }
    }

    // animate world
    if (st.locked && st.bridgeY < 0) st.bridgeY = Math.min(0, st.bridgeY + (Math.abs(BRIDGE_DOWN_Y) / 1.8) * dt);
    bridge.position.y = st.bridgeY - 0.25;
    if (glow) (glow.material as THREE.MeshBasicMaterial).opacity = st.locked ? 0.55 + 0.35 * Math.sin(t / 220) : 0;
    if (rim) (rim.material as THREE.MeshBasicMaterial).opacity = st.locked ? 0 : 0.25 + 0.2 * Math.sin(t / 300);
    crate.position.set(st.cx, 0.5, st.cz);
    star.rotation.y += dt * 1.6;
    star.position.y = STAR.y + Math.sin(t / 400) * 0.08;
    player.position.set(st.x, st.y, st.z);
    player.rotation.y += (((st.facing - player.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * 0.25;

    // third-person camera
    camPos.set(st.x - Math.sin(st.yaw) * 6.5, st.y + 3.8, st.z + Math.cos(st.yaw) * 6.5);
    camera.position.lerp(camPos, 0.15);
    camLook.set(st.x, st.y + 0.9, st.z);
    camera.lookAt(camLook);
    renderer.render(scene, camera);
  }
  camera.position.set(st.x, 4, st.z + 6.5);
  frame();

  return {
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      canvas.removeEventListener("pointerdown", pd);
      window.removeEventListener("pointerup", pu);
      window.removeEventListener("pointermove", pm);
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m) (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
      });
      for (const d of disposables) d.dispose();
      renderer.dispose();
    },
    samples: () => samples,
    events: () => events,
    elapsedMs: now,
    quit(reason = "quit") {
      if (!st.finished) {
        emit(reason);
        st.finished = true;
      }
    },
    press(key: string, down: boolean) {
      if (rp) return;
      if (down && key === " " && st.grounded) {
        st.vy = JUMP_V;
        st.grounded = false;
      }
      if (down) keys.add(key);
      else keys.delete(key);
    },
  };
}
