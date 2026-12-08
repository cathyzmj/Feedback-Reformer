// Shared contract for the 3D playtest. The game writes these, the server
// analyses them, the monitor draws them. Change with care: all four roles use it.
//
// World units: the level is a 20 x 14 grid of 1-unit tiles. x grows to the
// right, z grows toward the player's start. 3D position (x, z) is tile (x, z)
// on the monitor's top-down pixel map, so no conversion is needed.

export type Variant = "A" | "B"; // A = no hints + rough step, B = hints + ramp
export type RunSource = "sim" | "real";

// One sample every 100 ms (200 ms for simulated runs), as a compact tuple:
// [t ms since start, x, z, y height, camera yaw radians, move key held 0|1, crate x, crate z]
export type Sample = [number, number, number, number, number, 0 | 1, number, number];

export type EventType =
  | "start"
  | "crate_found" // first time within 2.5 units of the crate
  | "push_start" // crate first moves
  | "plate_on" // crate locked on the pressure plate, bridge starts rising
  | "island_reached" // crossed the bridge
  | "star" // collected the star: level complete
  | "fall" // fell into the gap, respawned
  | "interact_miss" // pressed E (interact) with nothing to interact with
  | "quit" // gave up
  | "timeout"; // the home screen's 15 s demo clock ran out (not a give-up)

export interface GameEvent {
  t: number;
  type: EventType;
  x: number;
  z: number;
}

export type BadgeType =
  | "CAMERA_PAN_LOOP" // spinning the camera / wandering before finding the crate
  | "LOW_AFFORDANCE" // lingering near the crate without pushing, or dead clicks
  | "GEOMETRY_SNAG" // holding move with almost no movement
  | "CAUSAL_DISCONNECT" // plate pressed but slow to find the bridge
  | "FAST_PROGRESSION"; // a step done quickly with no friction (positive)

export type NodeId = "discovery" | "affordance" | "mechanics" | "progression";

export interface Badge {
  type: BadgeType;
  node: NodeId;
  t0: number; // ms
  t1: number; // ms
  x: number; // where it happened (centre of the dashed box)
  z: number;
  detail: string; // e.g. "3.4s near crate, no push"
}

// The 4 questions after the level (labels in questions.ts)
export type SectionId = "crate" | "push" | "cross" | "star"; // in the order players meet them
export type HardestPart = SectionId | "nothing"; // old question, only on runs saved before the chart

export interface StatedAnswers {
  ease: number; // Q1 1-5 "How easy was it to figure out what to do?"
  enjoy?: number; // Q2 1-5 "Overall, how much did you enjoy this level?"
  difficulty?: Partial<Record<SectionId, number>>; // Q3 "Which part was hardest?" 0..5 per part, 5 = very hard
  sections?: Partial<Record<SectionId, number>>; // Q4 enjoyment per part, -5..+5, 0 = neutral
  hardest?: HardestPart; // old runs only
  replay?: number; // old runs only
  answerMs: number; // total time spent answering all four
}

export interface RunAnalysis {
  completed: boolean;
  durationMs: number;
  nodeMs: Record<NodeId, number | null>; // time spent in each step, null if never reached
  badges: Badge[];
  falls: number;
  pathLength: number;
  pathRedundancy: number; // 0..1, share of movement that was wasted
  // Said vs did
  didEase: number; // 1-5, worked out from behaviour
  inconsistent: boolean; // said easy, played like it was hard (and didn't explain)
  careless: boolean; // rushed or empty answers
  clean: boolean; // counts in the "clean data" view
  flags: string[]; // human-readable reasons
}

export interface PlayRun {
  id: string;
  source: RunSource;
  variant: Variant;
  createdAt: string;
  updatedAt: string;
  live: boolean; // still being played
  samples: Sample[];
  events: GameEvent[];
  answers: StatedAnswers | null;
  analysis: RunAnalysis | null;
  persona?: string; // simulated runs only: ground truth for the detector
}

export type RunSummary = Omit<PlayRun, "samples">;

// ---- API payloads ----

export interface AssignRunResponse {
  runId: string;
  variant: Variant;
}

export interface SaveRunRequest {
  id: string;
  variant: Variant;
  live: boolean;
  samples: Sample[];
  events: GameEvent[];
  answers: StatedAnswers | null;
}

export interface VariantInsight {
  variant: Variant;
  runs: number;
  completionRate: number; // 0..1
  avgDurationMs: number | null; // completed runs only
  avgNodeMs: Record<NodeId, number | null>;
  badgeRate: Record<BadgeType, number>; // share of runs with at least one
  avgRedundancy: number;
  avgFalls: number;
}

export interface RatingInsight {
  answers: number;
  enjoy: number | null; // mean 1-5
  sections: Record<SectionId, number | null>; // mean enjoyment -5..+5, from players who reached that part
  difficulty: Record<SectionId, number | null>; // mean 0..5, same players
}

export interface Recommendation {
  priority: "P1" | "P2" | "P3";
  title: string;
  action: string;
  evidence: string;
  badge: BadgeType | null;
  severity: number; // 0..1, share of players affected in the worse variant
  focus?: "falls" | "quit" | "wander"; // which recording illustrates a fix that has no badge
}

/** Who wrote the top 3 fixes shown on the monitor. */
export interface FixesSource {
  source: "ai" | "rules";
  model: string | null; // OpenRouter model id when AI is involved
  status: "ready" | "updating" | "writing" | "off" | "error";
  note: string;
}

export interface PlaytestStats {
  generatedAt: string;
  source: RunSource | "all";
  store: "supabase" | "local";
  totals: { runs: number; clean: number; flagged: number; live: number };
  variants: Record<Variant, VariantInsight>; // clean runs only
  frictionReductionPct: number | null; // B vs A completion time
  saidVsDid: {
    rawEase: number | null; // mean stated ease, all answers
    cleanEase: number | null; // mean stated ease, clean answers
    didEase: number | null; // mean behaviour-based ease, clean runs
    inconsistent: number;
    careless: number;
  };
  ratings: Record<Variant, RatingInsight>; // clean answers only
  detection: { tp: number; fp: number; fn: number; tn: number } | null; // sim only
  recommendations: Recommendation[]; // top 3, most severe first
  moreRecommendations?: Recommendation[]; // everything below the top 3 (rules only), most severe first
  fixesBy: FixesSource;
  verdict: { label: "Ship B" | "Tweak" | "Rework" | "Need more data"; reason: string; nextSteps: string[] };
  runs: RunSummary[]; // latest first, max 40
  liveRunId: string | null;
}
