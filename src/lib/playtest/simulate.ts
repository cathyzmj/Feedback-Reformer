// Seeded simulator: fake playtest runs in exactly the format the 3D game sends,
// so the monitor works before (and without) any real players.
// Each run has a known persona = ground truth for checking the detectors.

import { analyzeRun } from "./detect";
import { BRIDGE, CRATE_START, DAIS, PLATE, SPAWN, STAR, dist } from "./level";
import type { EventType, GameEvent, PlayRun, Sample, StatedAnswers, Variant } from "./types";
import { reachedSections, SECTIONS } from "./questions";

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DT = 200; // ms between simulated samples
const SPEED = 3.5; // units per second, same as the game
const r2 = (n: number) => Math.round(n * 100) / 100;

type AnswerStyle = "honest" | "careless" | "inflater";

interface Traits {
  lost: boolean; // spins the camera / wanders before finding the crate
  hesitant: boolean; // lingers at the crate, presses E
  disconnect: boolean; // doesn't notice the bridge rising
  snagger: boolean; // walks into the dais step (variant A only)
  faller: boolean; // walks off the edge early
  quitAt: null | "discovery" | "affordance" | "mechanics";
}

function traitsFor(variant: Variant, rnd: () => number): Traits {
  const a = variant === "A";
  const quitRoll = rnd();
  return {
    lost: rnd() < (a ? 0.45 : 0.12),
    hesitant: rnd() < (a ? 0.5 : 0.1),
    disconnect: rnd() < (a ? 0.4 : 0.08),
    snagger: a && rnd() < 0.55,
    faller: rnd() < (a ? 0.15 : 0.08),
    quitAt: quitRoll < (a ? 0.05 : 0.02) ? "discovery" : quitRoll < (a ? 0.1 : 0.03) ? "affordance" : quitRoll < (a ? 0.14 : 0.04) ? "mechanics" : null,
  };
}

class Walker {
  t = 0;
  x = SPAWN.x;
  z = SPAWN.z;
  y = 0;
  yaw = SPAWN.yaw;
  cx = CRATE_START.x;
  cz = CRATE_START.z;
  samples: Sample[] = [];
  events: GameEvent[] = [];
  found = false;
  constructor(private rnd: () => number) {
    this.emit("start");
    this.sample(0);
  }
  emit(type: EventType) {
    this.events.push({ t: this.t, type, x: r2(this.x), z: r2(this.z) });
  }
  sample(move: 0 | 1) {
    this.samples.push([this.t, r2(this.x), r2(this.z), r2(this.y), r2(this.yaw), move, r2(this.cx), r2(this.cz)]);
    if (!this.found && dist(this.x, this.z, this.cx, this.cz) <= 2.5) {
      this.found = true;
      this.emit("crate_found");
    }
  }
  /** Walk in a straight line. pushCrate keeps the crate just ahead of the player. */
  walkTo(tx: number, tz: number, opts: { pushCrate?: [number, number]; y?: (x: number) => number } = {}) {
    const d = dist(this.x, this.z, tx, tz);
    const steps = Math.max(1, Math.ceil(d / ((SPEED * DT) / 1000)));
    const targetYaw = Math.atan2(tx - this.x, -(tz - this.z));
    const x0 = this.x;
    const z0 = this.z;
    for (let i = 1; i <= steps; i++) {
      this.t += DT;
      this.x = x0 + ((tx - x0) * i) / steps + (this.rnd() - 0.5) * 0.04;
      this.z = z0 + ((tz - z0) * i) / steps + (this.rnd() - 0.5) * 0.04;
      this.yaw += (targetYaw - this.yaw) * 0.35;
      if (opts.y) this.y = opts.y(this.x);
      if (opts.pushCrate) {
        this.cx = this.x + opts.pushCrate[0];
        this.cz = this.z + opts.pushCrate[1];
      }
      this.sample(1);
    }
  }
  spin(ms: number, rad: number) {
    const steps = Math.ceil(ms / DT);
    for (let i = 0; i < steps; i++) {
      this.t += DT;
      this.yaw += rad / steps;
      this.sample(0);
    }
  }
  idle(ms: number, move: 0 | 1 = 0, jitter = 0.03) {
    const steps = Math.ceil(ms / DT);
    for (let i = 0; i < steps; i++) {
      this.t += DT;
      this.x += (this.rnd() - 0.5) * jitter;
      this.z += (this.rnd() - 0.5) * jitter;
      this.sample(move);
    }
  }
  respawn() {
    this.emit("fall");
    this.t += 1200;
    this.x = SPAWN.x;
    this.z = SPAWN.z;
    this.y = 0;
    this.sample(0);
  }
}

function simulateOne(i: number, variant: Variant, seed: number, now: number): PlayRun {
  const rnd = mulberry32(seed * 1000 + i);
  const tr = traitsFor(variant, rnd);
  const w = new Walker(rnd);
  const done = () => w.events.some((e) => e.type === "quit");
  const quit = () => {
    w.idle(800);
    w.emit("quit");
  };

  // 1. Discovery
  w.spin(1200 + rnd() * 800, (rnd() < 0.5 ? -1 : 1) * Math.PI * 0.5);
  if (tr.faller) {
    w.walkTo(11.6, 10 + rnd() * 2);
    w.walkTo(12.4, 10.5);
    w.respawn();
  }
  if (tr.lost) {
    w.spin(3000 + rnd() * 2500, Math.PI * (2.2 + rnd()));
    for (let k = 0; k < 2 + Math.floor(rnd() * 2); k++) w.walkTo(5 + rnd() * 6, 6 + rnd() * 7);
    w.spin(2000, -Math.PI * 1.2);
  }
  if (tr.quitAt === "discovery") quit();

  // 2. Find and push the crate (stand north of it, push toward +z)
  if (!done()) {
    w.walkTo(4.2, 3.6);
    w.walkTo(3.9, 2.2);
    w.walkTo(CRATE_START.x, 2.25);
    if (tr.hesitant) {
      const misses = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < misses; k++) {
        w.idle(900 + rnd() * 900);
        w.emit("interact_miss");
      }
      w.idle(1200 + rnd() * 2500);
    } else w.idle(300 + rnd() * 500);
    if (tr.quitAt === "affordance") quit();
  }
  if (!done()) {
    w.emit("push_start");
    w.walkTo(CRATE_START.x, PLATE.z - 1.25, { pushCrate: [0, 1.25] });
    w.walkTo(1.3, PLATE.z - 1.25);
    w.walkTo(1.3, PLATE.z);
    w.walkTo(PLATE.x - 1.25, PLATE.z, { pushCrate: [1.25, 0] });
    w.cx = PLATE.x;
    w.cz = PLATE.z;
    w.emit("plate_on");
    // 3. Mechanics: find the bridge
    if (tr.disconnect) {
      w.spin(2000 + rnd() * 2000, Math.PI * 1.3);
      w.walkTo(6 + rnd() * 3, 3 + rnd() * 3);
      w.spin(1500 + rnd() * 2000, -Math.PI);
    } else w.idle(1500 + rnd() * 600);
    if (tr.quitAt === "mechanics") quit();
  }
  if (!done()) {
    w.walkTo(11.5, 7.5);
    w.walkTo(BRIDGE.x1 + 0.2, 7.5);
    w.emit("island_reached");
    // 4. Progression: up onto the dais and grab the star
    if (variant === "B") {
      w.walkTo(15.5, 7);
      w.walkTo(DAIS.x0 + 0.4, 7, { y: (x) => Math.min(DAIS.top, Math.max(0, (DAIS.top * (x - 15.5)) / 1)) });
    } else {
      w.walkTo(DAIS.x0 - PLAYER_GAP, 7);
      const tries = tr.snagger ? 1 + Math.floor(rnd() * 2) : 0;
      for (let k = 0; k < tries; k++) {
        w.idle(1400 + rnd() * 2400, 1, 0.02);
        w.walkTo(DAIS.x0 - 0.8, 7.2);
        w.walkTo(DAIS.x0 - PLAYER_GAP, 7);
      }
      w.idle(300, 1, 0.01);
      w.y = 0.9;
      w.walkTo(DAIS.x0 + 0.4, 7, { y: () => DAIS.top });
    }
    w.walkTo(STAR.x, STAR.z, { y: () => DAIS.top });
    w.emit("star");
  }

  const base = analyzeRun({ samples: w.samples, events: w.events, answers: null });
  const struggled = base.didEase <= 3;
  const style: AnswerStyle = rnd() < 0.22 ? "careless" : rnd() < (struggled ? 0.3 : 0.1) ? "inflater" : "honest";
  let answers: StatedAnswers;
  const clamp5 = (n: number) => Math.max(1, Math.min(5, Math.round(n)));
  const reached = reachedSections(w.events);
  const rate = (score: (s: (typeof SECTIONS)[number]) => number, min = -5) =>
    Object.fromEntries(SECTIONS.filter((s) => reached.includes(s.id)).map((s) => [s.id, Math.max(min, Math.min(5, Math.round(score(s))))]));
  if (style === "careless")
    answers = { ease: rnd() < 0.8 ? 5 : 4, enjoy: 5, difficulty: rate(() => 0, 0), sections: rate(() => 5), answerMs: Math.round(900 + rnd() * 2900) };
  else if (style === "inflater")
    answers = { ease: 4 + Math.round(rnd()), enjoy: clamp5(4 + rnd()), difficulty: rate(() => rnd(), 0), sections: rate(() => 2 + rnd() * 3), answerMs: Math.round(4000 + rnd() * 6000) };
  else {
    // Honest players call the parts where they got stuck (or gave up) hard, and dislike them
    const stuck = new Set(base.badges.filter((b) => b.type !== "FAST_PROGRESSION").map((b) => b.node));
    if (!base.completed) stuck.add(SECTIONS[reached.length - 1].node);
    const sections = rate((s) => (stuck.has(s.node) ? -3 : 3) + (rnd() - 0.5) * 3);
    const values = Object.values(sections) as number[];
    const average = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
    answers = {
      ease: clamp5(base.didEase - 0.6 + (rnd() - 0.5) * 1.4),
      enjoy: clamp5(3 + average / 2 + (rnd() - 0.5)),
      difficulty: rate((s) => (stuck.has(s.node) ? 4 : 1) + (rnd() - 0.5) * 2, 0),
      sections,
      answerMs: Math.round(2800 + rnd() * 10000),
    };
  }

  const created = new Date(now - (200 - i) * 7 * 60 * 1000).toISOString();
  return {
    id: `sim-${seed}-${i}`,
    source: "sim",
    variant,
    createdAt: created,
    updatedAt: created,
    live: false,
    samples: w.samples,
    events: w.events,
    answers,
    analysis: analyzeRun({ samples: w.samples, events: w.events, answers }),
    persona: `${Object.entries(tr)
      .filter(([k, v]) => v && k !== "quitAt")
      .map(([k]) => k)
      .join("+") || "smooth"}${tr.quitAt ? `+quit_${tr.quitAt}` : ""}/${style}`,
  };
}

const PLAYER_GAP = 0.32;

export function simulateRuns(n = 200, seed = 42): PlayRun[] {
  const now = Date.now();
  return Array.from({ length: n }, (_, i) => simulateOne(i, i % 2 === 0 ? "A" : "B", seed, now));
}

/** Ground truth: is this simulated answer unreliable? */
export function simUnreliable(run: Pick<PlayRun, "source" | "persona" | "analysis">): boolean | null {
  if (run.source !== "sim" || !run.persona || !run.analysis) return null;
  const style = run.persona.split("/")[1];
  return style === "careless" || (style === "inflater" && run.analysis.didEase <= 2.5);
}
