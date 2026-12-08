// Rule-based detectors: movement samples + events in, badges and metrics out.
// No AI here on purpose: every badge can be explained in one sentence on stage.

import { BRIDGE, CRATE_START, IDEAL_PATH, NODE_TARGET_MS, PLATE, SPAWN, dist } from "./level";
import type { Badge, BadgeType, EventType, GameEvent, NodeId, RunAnalysis, Sample, StatedAnswers } from "./types";
import { SECTIONS, statedEase } from "./questions";

export const FRICTION: BadgeType[] = ["CAMERA_PAN_LOOP", "LOW_AFFORDANCE", "GEOMETRY_SNAG", "CAUSAL_DISCONNECT"];

const RULES = {
  panWindowMs: 4000,
  panWindowRad: 2 * Math.PI, // a full spin inside 4 s
  panTotalRad: 3 * Math.PI, // or 540 degrees in total before finding the crate
  wanderFactor: 2.2, // or walked 2.2x the direct distance to the crate
  nearCrate: 2.0,
  lingerMs: 3000,
  deadClicks: 2,
  snagWindowMs: 1000,
  snagMaxMove: 0.15,
  disconnectMs: 6000,
  answerMinMs: 3000, // all the questions in under 3 s = not read
};

interface Input {
  samples: Sample[];
  events: GameEvent[];
  answers: StatedAnswers | null;
}

const first = (events: GameEvent[], type: EventType) => events.find((e) => e.type === type) ?? null;

function posAt(samples: Sample[], t: number): { x: number; z: number } {
  let best = samples[0];
  for (const s of samples) {
    if (s[0] > t) break;
    best = s;
  }
  return best ? { x: best[1], z: best[2] } : { x: SPAWN.x, z: SPAWN.z };
}

function meanPos(samples: Sample[], t0: number, t1: number) {
  const inside = samples.filter((s) => s[0] >= t0 && s[0] <= t1);
  if (!inside.length) return posAt(samples, t0);
  return {
    x: inside.reduce((a, s) => a + s[1], 0) / inside.length,
    z: inside.reduce((a, s) => a + s[2], 0) / inside.length,
  };
}

const angleDelta = (a: number, b: number) => {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d);
};

const sec = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

export function nodeAt(t: number, marks: { found: number | null; push: number | null; island: number | null }): NodeId {
  if (marks.found === null || t < marks.found) return "discovery";
  if (marks.push === null || t < marks.push) return "affordance";
  if (marks.island === null || t < marks.island) return "mechanics";
  return "progression";
}

export function analyzeRun({ samples, events, answers }: Input): RunAnalysis {
  const end = samples.length ? samples[samples.length - 1][0] : 0;
  const tFound = first(events, "crate_found")?.t ?? null;
  const tPush = first(events, "push_start")?.t ?? null;
  const tPlate = first(events, "plate_on")?.t ?? null;
  const tIsland = first(events, "island_reached")?.t ?? null;
  const tStar = first(events, "star")?.t ?? null;
  const marks = { found: tFound, push: tPush, island: tIsland };
  const badges: Badge[] = [];

  // 1. Discovery: camera spinning or wandering before the crate is found
  {
    const stop = tFound ?? end;
    const disc = samples.filter((s) => s[0] <= stop);
    let total = 0;
    let flagT: number | null = null;
    let walked = 0;
    for (let i = 1; i < disc.length; i++) {
      total += angleDelta(disc[i - 1][4], disc[i][4]);
      const step = dist(disc[i - 1][1], disc[i - 1][2], disc[i][1], disc[i][2]);
      if (step < 1.5) walked += step;
      // full spin inside a 4 s window?
      if (flagT === null) {
        let w = 0;
        for (let j = i; j > 0 && disc[i][0] - disc[j][0] < RULES.panWindowMs; j--) w += angleDelta(disc[j - 1][4], disc[j][4]);
        if (w >= RULES.panWindowRad) flagT = disc[i][0];
      }
    }
    const direct = dist(SPAWN.x, SPAWN.z, CRATE_START.x, CRATE_START.z);
    const wandered = walked > direct * RULES.wanderFactor;
    if (flagT !== null || total >= RULES.panTotalRad || wandered) {
      const t0 = flagT !== null ? Math.max(0, flagT - RULES.panWindowMs) : 0;
      badges.push({
        type: "CAMERA_PAN_LOOP",
        node: "discovery",
        t0,
        t1: stop,
        ...meanPos(samples, t0, stop),
        detail: `turned camera ${Math.round((total * 180) / Math.PI)}°, walked ${walked.toFixed(0)}m before finding the crate`,
      });
    }
  }

  // 2. Affordance: next to the crate but not pushing, or pressing E at nothing
  if (tFound !== null) {
    const stop = tPush ?? end;
    let runStart: number | null = null;
    let longest = 0;
    let longestStart = tFound;
    for (const s of samples) {
      if (s[0] < tFound || s[0] > stop) continue;
      const near = dist(s[1], s[2], CRATE_START.x, CRATE_START.z) <= RULES.nearCrate;
      if (near && runStart === null) runStart = s[0];
      if ((!near || s[0] === stop) && runStart !== null) {
        if (s[0] - runStart > longest) {
          longest = s[0] - runStart;
          longestStart = runStart;
        }
        runStart = null;
      }
    }
    if (runStart !== null && stop - runStart > longest) {
      longest = stop - runStart;
      longestStart = runStart;
    }
    const misses = events.filter((e) => e.type === "interact_miss" && e.t >= tFound && e.t <= stop).length;
    if (longest >= RULES.lingerMs || misses >= RULES.deadClicks) {
      const parts = [];
      if (longest >= RULES.lingerMs) parts.push(`${sec(longest)} next to the crate, no push`);
      if (misses) parts.push(`${misses} dead click${misses > 1 ? "s" : ""}`);
      badges.push({
        type: "LOW_AFFORDANCE",
        node: "affordance",
        t0: longestStart,
        t1: longestStart + Math.max(longest, 1000),
        x: CRATE_START.x,
        z: CRATE_START.z,
        detail: parts.join(" · "),
      });
    }
  }

  // 3. Terrain: holding move but barely moving (snagged on geometry)
  {
    const intervals: [number, number][] = [];
    let j = 0;
    for (let i = 0; i < samples.length; i++) {
      while (j < samples.length && samples[j][0] - samples[i][0] < RULES.snagWindowMs) j++;
      if (j >= samples.length) break;
      let held = true;
      for (let k = i; k <= j; k++) if (!samples[k][5]) held = false;
      const moved = dist(samples[i][1], samples[i][2], samples[j][1], samples[j][2]);
      if (held && moved < RULES.snagMaxMove) {
        const last = intervals[intervals.length - 1];
        if (last && samples[i][0] <= last[1]) last[1] = samples[j][0];
        else intervals.push([samples[i][0], samples[j][0]]);
      }
    }
    for (const [t0, t1] of intervals.slice(0, 5)) {
      badges.push({
        type: "GEOMETRY_SNAG",
        node: nodeAt(t0, marks),
        t0,
        t1,
        ...posAt(samples, t0),
        detail: `held move ${sec(t1 - t0)}, moved under ${RULES.snagMaxMove}m`,
      });
    }
  }

  // 3b. Causal disconnect: plate pressed, but slow to find the bridge
  if (tPlate !== null) {
    const onBridge = samples.find((s) => s[0] > tPlate && s[1] >= BRIDGE.x0 && s[2] >= BRIDGE.z0 && s[2] <= BRIDGE.z1);
    const gap = (onBridge ? onBridge[0] : end) - tPlate;
    if (gap > RULES.disconnectMs) {
      badges.push({
        type: "CAUSAL_DISCONNECT",
        node: "mechanics",
        t0: tPlate,
        t1: tPlate + gap,
        x: PLATE.x,
        z: PLATE.z,
        detail: `bridge rose out of view: ${sec(gap)} to find it`,
      });
    }
  }

  const nodeMs: Record<NodeId, number | null> = {
    discovery: tFound,
    affordance: tFound !== null && tPush !== null ? tPush - tFound : null,
    mechanics: tPush !== null && tIsland !== null ? tIsland - tPush : null,
    progression: tIsland !== null && tStar !== null ? tStar - tIsland : null,
  };

  // 4. Fast progression (positive): a step done under target with no friction in it
  const nodeEnds: Record<NodeId, number | null> = { discovery: tFound, affordance: tPush, mechanics: tIsland, progression: tStar };
  for (const node of Object.keys(NODE_TARGET_MS) as NodeId[]) {
    const ms = nodeMs[node];
    const end_ = nodeEnds[node];
    if (ms === null || end_ === null || ms > NODE_TARGET_MS[node]) continue;
    if (badges.some((b) => b.node === node && FRICTION.includes(b.type))) continue;
    badges.push({ type: "FAST_PROGRESSION", node, t0: end_ - ms, t1: end_, ...posAt(samples, end_), detail: `${node} in ${sec(ms)}` });
  }

  badges.sort((a, b) => a.t0 - b.t0);

  const falls = events.filter((e) => e.type === "fall").length;
  let pathLength = 0;
  for (let i = 1; i < samples.length; i++) {
    const d = dist(samples[i - 1][1], samples[i - 1][2], samples[i][1], samples[i][2]);
    if (d < 1.5) pathLength += d; // ignore respawn teleports
  }
  const pathRedundancy = pathLength > 0 ? Math.min(1, Math.max(0, (pathLength - IDEAL_PATH) / pathLength)) : 0;

  const completed = tStar !== null;
  const durationMs = tStar ?? end;
  const friction = badges.filter((b) => FRICTION.includes(b.type)).length;
  let didEase = 5 - Math.min(2.5, friction * 0.6) - Math.min(1, falls * 0.5) - (durationMs > 90000 ? 1 : 0);
  // A run cut off by the demo clock isn't a give-up, so don't score it as one
  const cutOff = !completed && events.some((e) => e.type === "timeout");
  if (!completed && !cutOff) didEase = Math.min(didEase, 1.5);
  didEase = Math.max(1, Math.round(didEase * 2) / 2);

  const flags: string[] = [];
  let careless = false;
  let inconsistent = false;
  if (answers) {
    careless = answers.answerMs < RULES.answerMinMs;
    if (careless) flags.push(`answered in ${sec(answers.answerMs)}`);
    // Calling a part hard (3+ of 5) where they really struggled counts as a thoughtful answer
    const frictionNodes = new Set(badges.filter((b) => FRICTION.includes(b.type)).map((b) => b.node));
    const named = SECTIONS.some((s) => frictionNodes.has(s.node) && (answers.difficulty?.[s.id] ?? 0) >= 3);
    const ease = statedEase(answers);
    const saidEasy = ease !== null && ease >= 4 && !named && (didEase <= 2.5 || friction >= 2);
    const rated = Object.values(answers.difficulty ?? {});
    const saidNothing = friction >= 2 && rated.length > 0 && rated.every((v) => v <= 1);
    inconsistent = saidEasy || saidNothing;
    if (saidEasy) flags.push(friction >= 2 ? `rated it easy despite ${friction} stuck moments` : `rated it easy, played like ${didEase}/5`);
    else if (saidNothing) flags.push(`said no part was hard, hit ${friction} stuck moments`);
  }

  return {
    completed,
    durationMs,
    nodeMs,
    badges,
    falls,
    pathLength: Math.round(pathLength * 10) / 10,
    pathRedundancy: Math.round(pathRedundancy * 100) / 100,
    didEase,
    inconsistent,
    careless,
    clean: !careless && !inconsistent,
    flags,
  };
}
