// Shared contract for the whole app. Agree changes here before building against them.

export type Variant = "A" | "B";
export type Source = "sim" | "real";
export type SourceFilter = Source | "all";

export type ModuleId = "onboarding" | "levels" | "story" | "shop";

export type QuestionKind = "rating" | "choice" | "open" | "attention";

export interface Question {
  id: string;
  kind: QuestionKind;
  prompt: string;
  /** rating/attention: exactly 5 labels, answer is the 1-based index. choice: any number of labels, answer is the label. */
  options?: string[];
  /** attention only: the 1-based option that must be picked */
  correct?: number;
  placeholder?: string;
}

export interface ModuleDef {
  id: ModuleId;
  place: string; // quest node name, e.g. "Trial Caverns"
  topic: string; // e.g. "Levels & difficulty"
  blurb: string;
  questions: Question[];
}

export type AnswerValue = string | number;

export interface ModuleAnswer {
  moduleId: ModuleId;
  answers: Record<string, AnswerValue>; // questionId -> value
  timingsMs: Record<string, number>; // questionId -> ms spent on it
  completedAt: string; // ISO
}

export type Flag =
  | "straight_lining"
  | "speeding"
  | "attention_failed"
  | "lazy_open"
  | "off_topic"
  | "inconsistent";

export interface FlagHit {
  flag: Flag;
  moduleId: ModuleId | null;
  detail: string; // human-readable, shown in the live feed
  penalty: number;
}

export type EffortBand = "careful" | "check" | "low";

/** AI-judged flags, written by /api/analyze */
export interface AiFlag {
  flag: "off_topic" | "inconsistent";
  moduleId: ModuleId;
  detail: string;
}

export interface ResponseRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  source: Source;
  variant: Variant;
  moduleOrder: ModuleId[];
  modules: Partial<Record<ModuleId, ModuleAnswer>>;
  modulesCompleted: number;
  effortScore: number | null; // null until at least one module is saved
  band: EffortBand | null;
  flags: FlagHit[];
  aiFlags: AiFlag[];
  /** Ground truth for simulated players only */
  simIsCareless: boolean | null;
  persona: string | null;
}

// ---------- API payloads ----------

export interface AssignRequest {
  forceVariant?: Variant;
}

export interface AssignResponse {
  responseId: string;
  variant: Variant;
  moduleOrder: ModuleId[];
}

export interface SaveModulesRequest {
  responseId: string;
  modules: ModuleAnswer[]; // B sends one at a time; A sends all four at the end
}

export interface SaveModulesResponse {
  effortScore: number | null;
  band: EffortBand | null;
  modulesCompleted: number;
  rewardEarned: number; // total base reward so far
  bonusUnlocked: boolean; // careful-explorer chest (only once all modules done)
}

export interface VariantStats {
  started: number;
  completedAny: number;
  completedAll: number;
  flagged: number; // band === "low"
  cleanComplete: number;
  cleanPerTester: number; // cleanComplete / started
  avgOpenLength: number;
}

export interface FeedItem {
  id: string;
  at: string;
  variant: Variant;
  source: Source;
  modulesCompleted: number;
  effortScore: number | null;
  band: EffortBand | null;
  reason: string;
}

export interface FunnelRow {
  moduleId: ModuleId;
  label: string;
  A: number;
  B: number;
}

export interface Level2Stats {
  rawMean: number | null;
  cleanMean: number | null;
  rawN: number;
  cleanN: number;
  threshold: number;
  tooHardShareClean: number | null;
}

export interface DetectionStats {
  truePositive: number; // careless, caught
  falseNegative: number; // careless, missed
  falsePositive: number; // careful, flagged
  trueNegative: number;
  detectionRate: number | null;
  falsePositiveRate: number | null;
}

export interface Stats {
  generatedAt: string;
  source: SourceFilter;
  store: "supabase" | "local";
  totals: { all: number; real: number; sim: number };
  /** A/B comparison and funnel always use REAL players only */
  variants: Record<Variant, VariantStats>;
  /** For the selected source: responses with >= 1 module, and how many are low effort */
  quality: { answered: number; flagged: number };
  level2: Level2Stats;
  detection: DetectionStats; // computed on simulated rows only
  funnel: FunnelRow[]; // real players only
  feed: FeedItem[];
}

export interface Recommendation {
  problem: string;
  evidence: string[]; // player quotes
  playersAffected: string; // e.g. "41 of 118 clean responses"
  fix: string;
  priority: "P1" | "P2" | "P3";
}

export interface Theme {
  moduleId: ModuleId;
  theme: string;
  count: number;
  quotes: string[];
}

export interface Analysis {
  generatedAt: string;
  mode: "ai" | "offline";
  model: string | null;
  themes: Theme[];
  recommendations: Recommendation[];
  aiFlagsApplied: number;
}
