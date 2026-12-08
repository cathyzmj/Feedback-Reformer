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

// Original blocky art: grass blocks, pixel textures drawn in code (16 x 16),
// trees, plank bridge. Variant A: the crate uses the same stone texture as the
// decor blocks so it blends in. Variant B: a bright gold crate with a glowing rim.
const COLORS = {
  sky: "#8fd0ff",
  fog: "#c4e7ff",
  plate: "#b9b9b9",
  plateOn: "#7fe0a0",
  glow: "#7fe3ff",
  star: "#f5c451",
};

type Painter = (g: CanvasRenderingContext2D, rnd: () => number) => void;

function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** A 16 x 16 pixel texture, drawn once, with crisp (nearest) filtering. */
function pixelTexture(paint: Painter, seed: number) {
  const c = document.createElement("canvas");
  c.width = c.height = 16;
  const g = c.getContext("2d")!;
  paint(g, seeded(seed));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const noise =
  (palette: string[], from = 0, to = 16): Painter =>
  (g, rnd) => {
    for (let y = from; y < to; y++)
      for (let x = 0; x < 16; x++) {
        g.fillStyle = palette[Math.floor(rnd() * palette.length)];
        g.fillRect(x, y, 1, 1);
      }
  };

const GRASS = ["#6abb3e", "#5fae35", "#77c84a", "#64b53a", "#6fbf42"];
const DIRT = ["#8b5a2b", "#7a4e25", "#96643a", "#6f4520", "#85552a"];
const STONE = ["#8e8e8e", "#9a9a9a", "#828282", "#a3a3a3", "#7a7a7a"];

const PAINT: Record<string, Painter> = {
  grassTop: noise(GRASS),
  dirt: noise(DIRT),
  grassSide: (g, rnd) => {
    noise(DIRT)(g, rnd);
    noise(GRASS, 0, 3)(g, rnd);
    for (let x = 0; x < 16; x++)
      if (rnd() < 0.55) {
        g.fillStyle = GRASS[Math.floor(rnd() * GRASS.length)];
        g.fillRect(x, 3, 1, rnd() < 0.4 ? 2 : 1);
      }
  },
  stone: (g, rnd) => {
    noise(STONE)(g, rnd);
    g.fillStyle = "#6c6c6c"; // a few cracks so it reads as rough stone
    for (const [x, y, w, h] of [[1, 4, 5, 1], [9, 2, 1, 4], [3, 11, 1, 3], [10, 10, 5, 1], [12, 13, 1, 2]]) g.fillRect(x, y, w, h);
  },
  planks: (g, rnd) => {
    noise(["#b88a4e", "#ad8045", "#c29357", "#a97c42"])(g, rnd);
    g.fillStyle = "#7a5530";
    for (const y of [3, 7, 11, 15]) g.fillRect(0, y, 16, 1);
    for (const [x, y] of [[5, 0], [12, 4], [2, 8], [9, 12]]) g.fillRect(x, y, 1, 3);
  },
  log: (g, rnd) => {
    noise(["#6b4a2b", "#5c3f24", "#76522f"])(g, rnd);
    g.fillStyle = "#4a321c";
    for (const x of [2, 7, 11, 14]) g.fillRect(x, 0, 1, 16);
  },
  leaves: (g, rnd) => {
    noise(["#3f8f2f", "#4a9e38", "#367f28", "#2f7224"])(g, rnd);
    g.fillStyle = "#24591b";
    for (let i = 0; i < 14; i++) g.fillRect(Math.floor(rnd() * 16), Math.floor(rnd() * 16), 1, 1);
  },
  gold: (g, rnd) => {
    noise(["#f6c431", "#f2bb24", "#f9cf4a"])(g, rnd);
    g.fillStyle = "#b8860b";
    g.fillRect(0, 0, 16, 1);
    g.fillRect(0, 15, 16, 1);
    g.fillRect(0, 0, 1, 16);
    g.fillRect(15, 0, 1, 16);
    g.fillStyle = "#fff3c4"; // diamond emblem
    for (const [x, y, w] of [[7, 4, 2], [6, 5, 4], [5, 6, 6], [4, 7, 8], [4, 8, 8], [5, 9, 6], [6, 10, 4], [7, 11, 2]]) g.fillRect(x, y, w, 1);
    g.fillStyle = "#ffe27a";
    g.fillRect(2, 2, 3, 1);
    g.fillRect(2, 2, 1, 3);
  },
};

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
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.sky);
  scene.fog = new THREE.Fog(COLORS.fog, 24, 60);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);

  scene.add(new THREE.HemisphereLight("#ffffff", "#8a7a5a", 1.6));
  const sun = new THREE.DirectionalLight("#fff6e0", 2.2);
  sun.position.set(4, 16, 10);
  sun.target.position.set(10, 0, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
  scene.add(sun, sun.target);

  const disposables: { dispose(): void }[] = [];
  const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });

  // One base texture per kind; each block gets a clone with its own repeat so pixels stay 1 per 1/16 unit.
  const base: Record<string, THREE.CanvasTexture> = {};
  Object.entries(PAINT).forEach(([k, p], i) => {
    base[k] = pixelTexture(p, 1000 + i * 97);
    disposables.push(base[k]);
  });
  const skin = (kind: string, rx: number, ry: number, offY = 0) => {
    const t = base[kind].clone();
    t.repeat.set(rx, ry);
    t.offset.set(0, offY);
    t.needsUpdate = true;
    disposables.push(t);
    return new THREE.MeshStandardMaterial({ map: t, roughness: 1 });
  };

  type Look = { top: string; side: string; bottom?: string; sideStretch?: boolean };
  /** A textured block. Faces: +x, -x, +y (top), -y, +z, -z. */
  function block(w: number, h: number, d: number, x: number, y: number, z: number, look: Look) {
    const geo = new THREE.BoxGeometry(w, h, d);
    // grass sides keep their green lip at the top edge: one texture tile tall, stretched to the block height
    const ry = look.sideStretch ? 1 : h;
    const oy = look.sideStretch ? 0 : Math.ceil(h) - h;
    const mats = [
      skin(look.side, d, ry, oy),
      skin(look.side, d, ry, oy),
      skin(look.top, w, d),
      skin(look.bottom ?? look.side, w, d),
      skin(look.side, w, ry, oy),
      skin(look.side, w, ry, oy),
    ];
    const mesh = new THREE.Mesh(geo, mats);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    disposables.push(geo);
    return mesh;
  }
  const GRASS_BLOCK: Look = { top: "grassTop", side: "grassSide", bottom: "dirt", sideStretch: true };
  const DIRT_BLOCK: Look = { top: "dirt", side: "dirt" };
  const STONE_BLOCK: Look = { top: "stone", side: "stone" };
  const PLANK_BLOCK: Look = { top: "planks", side: "planks" };

  // Floating grass islands: plaza (left) and island (right), with dirt underneath
  const slab = (r: { x0: number; x1: number; z0: number; z1: number }) => {
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    block(w, 1, d, r.x0 + w / 2, -0.5, r.z0 + d / 2, GRASS_BLOCK);
    block(w - 1, 2, d - 1, r.x0 + w / 2, -2, r.z0 + d / 2, DIRT_BLOCK);
    block(w - 3, 1.5, d - 3, r.x0 + w / 2, -3.6, r.z0 + d / 2, STONE_BLOCK);
  };
  slab(PLAZA);
  slab(ISLAND);

  // Back terrace and steps (scenery only, out of reach)
  block(WORLD_W - 6, 1, 1.6, 7, 0.5, -0.8, GRASS_BLOCK);
  block(4, 2, 1.2, 6, 1, -2.2, GRASS_BLOCK);
  // Distant floating grass blocks
  const floaters = [
    [-6, 2, -8, 2],
    [26, 4, -6, 3],
    [24, -3, 18, 2],
    [-8, -2, 16, 3],
    [10, 7, -14, 2],
    [32, 1, 6, 2],
  ];
  for (const [x, y, z, s] of floaters) {
    block(s, 1, s, x, y, z, GRASS_BLOCK);
    block(s - 1 || 1, 1, s - 1 || 1, x, y - 1, z, DIRT_BLOCK);
  }
  // Blocky clouds
  const cloudMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.92 });
  disposables.push(cloudMat);
  for (const [x, y, z, w, d] of [
    [-4, 11, -6, 6, 3],
    [14, 13, -12, 8, 4],
    [28, 12, 2, 5, 3],
    [6, 12, 20, 7, 3],
  ]) {
    const g = new THREE.BoxGeometry(w, 1, d);
    disposables.push(g);
    const m = new THREE.Mesh(g, cloudMat);
    m.position.set(x, y, z);
    scene.add(m);
  }

  // Pillars become trees (same solid footprint): log trunk + leaf block on top
  for (const p of PILLARS) {
    const cx = (p.x0 + p.x1) / 2;
    const cz = (p.z0 + p.z1) / 2;
    block(p.x1 - p.x0, 3, p.z1 - p.z0, cx, 1.5, cz, { top: "log", side: "log" });
    block(2.2, 1.6, 2.2, cx, 3.6, cz, { top: "leaves", side: "leaves" });
    block(1.2, 0.8, 1.2, cx, 4.8, cz, { top: "leaves", side: "leaves" });
  }
  // Decor: stone blocks (the crate in A uses the same stone, so it blends in)
  for (const d of DECOR) block(1, 1, 1, (d.x0 + d.x1) / 2, 0.5, (d.z0 + d.z1) / 2, STONE_BLOCK);

  // Dais with the star (+ plank ramp in B)
  block(DAIS.x1 - DAIS.x0, DAIS.top, DAIS.z1 - DAIS.z0, (DAIS.x0 + DAIS.x1) / 2, DAIS.top / 2, (DAIS.z0 + DAIS.z1) / 2, GRASS_BLOCK);
  if (variant === "B") {
    const len = Math.hypot(RAMP.x1 - RAMP.x0, DAIS.top);
    const ramp = block(len, 0.1, RAMP.z1 - RAMP.z0, (RAMP.x0 + RAMP.x1) / 2, DAIS.top / 2, (RAMP.z0 + RAMP.z1) / 2, PLANK_BLOCK);
    ramp.rotation.z = Math.atan2(DAIS.top, RAMP.x1 - RAMP.x0);
  }
  const starGeo = new THREE.ExtrudeGeometry(starShape(), { depth: 0.14, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03 });
  starGeo.center();
  const star = new THREE.Mesh(starGeo, mat(COLORS.star, { emissive: "#f5a623", emissiveIntensity: 0.55, metalness: 0.3, roughness: 0.4 }));
  star.position.set(STAR.x, STAR.y, STAR.z);
  star.castShadow = true;
  scene.add(star);
  disposables.push(starGeo);

  // Pressure plate: a flat square stone plate that sinks when pressed
  const plateGeo = new THREE.BoxGeometry(0.9, 0.08, 0.9);
  const plateMat = mat(COLORS.plate);
  const plate = new THREE.Mesh(plateGeo, plateMat);
  plate.position.set(PLATE.x, 0.04, PLATE.z);
  plate.receiveShadow = true;
  scene.add(plate);
  disposables.push(plateGeo);

  // Bridge (rises when the plate is pressed): planks
  const bridge = block(BRIDGE.x1 - BRIDGE.x0, 0.5, BRIDGE.z1 - BRIDGE.z0, (BRIDGE.x0 + BRIDGE.x1) / 2, BRIDGE_DOWN_Y - 0.25, (BRIDGE.z0 + BRIDGE.z1) / 2, PLANK_BLOCK);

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

  // Crate: A = stone like the decor blocks, B = bright gold block with a glowing rim
  const crateGeo = new THREE.BoxGeometry(1, 1, 1);
  const crateLook = variant === "A" ? "stone" : "gold";
  const crate = new THREE.Mesh(crateGeo, skin(crateLook, 1, 1));
  crate.castShadow = crate.receiveShadow = true;
  scene.add(crate);
  disposables.push(crateGeo);
  let rim: THREE.Mesh | null = null;
  if (variant === "B") {
    const g = new THREE.BoxGeometry(1.12, 1.12, 1.12);
    rim = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: "#ffd77a", transparent: true, opacity: 0.35, side: THREE.BackSide }));
    crate.add(rim);
    disposables.push(g);
  }

  // Player: an original blocky explorer (orange jacket, yellow headband, charcoal trousers).
  // Front faces +z. Arms and legs hang from pivots so they can swing while walking.
  const player = new THREE.Group();
  const cube = (w: number, h: number, d: number, color: string, pos: [number, number, number], parent: THREE.Object3D = player) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(geo, mat(color, { roughness: 1 }));
    m.position.set(...pos);
    m.castShadow = true;
    parent.add(m);
    disposables.push(geo);
    return m;
  };
  const limb = (x: number, y: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    player.add(pivot);
    return pivot;
  };
  const legL = limb(-0.1, 0.44);
  const legR = limb(0.1, 0.44);
  for (const leg of [legL, legR]) {
    cube(0.18, 0.32, 0.2, "#3d3d4f", [0, -0.16, 0], leg); // trousers
    cube(0.19, 0.12, 0.22, "#5a3b22", [0, -0.38, 0.01], leg); // boots
  }
  cube(0.4, 0.42, 0.24, "#e8733a", [0, 0.65, 0]); // jacket
  cube(0.4, 0.06, 0.25, "#7a4a2a", [0, 0.47, 0]); // belt
  cube(0.3, 0.3, 0.12, "#8a5a33", [0, 0.67, -0.17]); // satchel on the back
  const armL = limb(-0.27, 0.84);
  const armR = limb(0.27, 0.84);
  for (const arm of [armL, armR]) {
    cube(0.14, 0.32, 0.16, "#e8733a", [0, -0.14, 0], arm);
    cube(0.13, 0.1, 0.15, "#e9b48a", [0, -0.34, 0], arm); // hands
  }
  const head = new THREE.Group();
  head.position.set(0, 1.07, 0);
  player.add(head);
  cube(0.4, 0.4, 0.4, "#e9b48a", [0, 0, 0], head); // face
  cube(0.42, 0.14, 0.42, "#2b1d14", [0, 0.15, -0.01], head); // hair
  cube(0.43, 0.06, 0.43, "#ffd23f", [0, 0.07, 0], head); // headband
  cube(0.42, 0.2, 0.06, "#2b1d14", [0, -0.02, -0.2], head); // hair at the back
  cube(0.06, 0.06, 0.02, "#1b1b2a", [-0.09, -0.02, 0.205], head); // eyes
  cube(0.06, 0.06, 0.02, "#1b1b2a", [0.09, -0.02, 0.205], head);
  cube(0.12, 0.03, 0.02, "#a8614a", [0, -0.12, 0.205], head); // mouth
  scene.add(player);
  let walkT = 0;
  let walking = false;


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
    // Once the run is over, leave the keys to the question screens
    if (!st.finished && ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", " ", "q", "e", "f"].includes(k)) e.preventDefault();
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
    walking = a[5] === 1;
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
      walking = moving;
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
    plate.position.y = st.locked ? 0.015 : 0.04;
    if (st.finished) walking = false;
    walkT = walking ? walkT + dt * 9 : 0;
    const swing = Math.sin(walkT) * 0.7;
    legL.rotation.x = swing;
    legR.rotation.x = -swing;
    armL.rotation.x = -swing * 0.8;
    armR.rotation.x = swing * 0.8;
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
