import type { ModuleDef, ModuleId } from "./types";

// Fictional game & currency. Do not use real game names, characters or art.
export const GAME_NAME = "Lanternreach";
export const CURRENCY = "Glimmer";

export const MODULE_REWARD = 40;
export const BONUS_REWARD = 80;

// Effort-score thresholds (see plan section 4.4)
export const CAREFUL_MIN = 75;
export const LOW_MAX = 50; // score < 50 => "low"
export const SPEEDING_MS_PER_QUESTION = 2000; // provisional
export const LAZY_OPEN_MIN_CHARS = 5;

/** Context for real testers who never played the (fictional) game. */
export const BETA_RECAP = [
  "Level 1 · Lantern Gate: the tutorial: move, jump, light your lantern.",
  "Level 2 · Ember Caverns: time your jumps across collapsing bridges.",
  "Level 3 · Moth Library: a light-and-shadow puzzle.",
  "You met Wren, Hesk, Tallis and Mire, and visited the Festival of Sparks shop.",
];

const DIFFICULTY = ["Far too easy", "A bit easy", "Just right", "A bit hard", "Far too hard"];

export const MODULES: ModuleDef[] = [
  {
    id: "onboarding",
    place: "Tutorial Shore",
    topic: "Onboarding",
    blurb: "Your first ten minutes in Lanternreach.",
    questions: [
      {
        id: "onb_clarity",
        kind: "rating",
        prompt: "How clear was the tutorial?",
        options: ["Very unclear", "Unclear", "Okay", "Clear", "Very clear"],
      },
      {
        id: "onb_length",
        kind: "rating",
        prompt: "How long did the tutorial feel?",
        options: ["Far too short", "A bit short", "About right", "A bit long", "Far too long"],
      },
      {
        id: "onb_confusing",
        kind: "choice",
        prompt: "Which tutorial step confused you most?",
        options: ["Moving and jumping", "Using the lantern", "Crafting", "Map and fast travel", "None were confusing"],
      },
      {
        id: "onb_open",
        kind: "open",
        prompt: "What would you change first about the first ten minutes?",
        placeholder: "Be specific: which step, what happened…",
      },
    ],
  },
  {
    id: "levels",
    place: "Trial Caverns",
    topic: "Levels & difficulty",
    blurb: "Lantern Gate, Ember Caverns and the Moth Library.",
    questions: [
      { id: "lvl_l2_difficulty", kind: "rating", prompt: "How did Level 2 (Ember Caverns) feel?", options: DIFFICULTY },
      {
        id: "lvl_l2_overall",
        kind: "rating",
        prompt: "Overall, how would you rate Level 2?",
        options: ["Poor", "Fair", "Good", "Very good", "Excellent"],
      },
      {
        id: "lvl_attention",
        kind: "attention",
        prompt: "Quick check: for this question, please select “A bit hard”.",
        options: DIFFICULTY,
        correct: 4,
      },
      {
        id: "lvl_stuck",
        kind: "choice",
        prompt: "Where did you get stuck the longest?",
        options: ["Level 1 · Lantern Gate", "Level 2 · Ember Caverns", "Level 3 · Moth Library", "I didn't get stuck"],
      },
      {
        id: "lvl_open",
        kind: "open",
        prompt: "Describe the hardest moment in the levels you played.",
        placeholder: "Where were you, what went wrong, how many tries…",
      },
    ],
  },
  {
    id: "story",
    place: "Hero's Hall",
    topic: "Characters & story",
    blurb: "Wren, Hesk, Tallis and Mire.",
    questions: [
      {
        id: "sty_hook",
        kind: "rating",
        prompt: "How much do you want to know what happens next?",
        options: ["Not at all", "A little", "Somewhat", "Quite a lot", "Very much"],
      },
      {
        id: "sty_follow",
        kind: "rating",
        prompt: "How easy was the story to follow?",
        options: ["Very hard", "Hard", "Okay", "Easy", "Very easy"],
      },
      {
        id: "sty_character",
        kind: "choice",
        prompt: "Which character would you play most?",
        options: ["Wren, the lantern scout", "Hesk, the oak-grandmother", "Tallis, the tinkerer", "Mire, the shadow guide"],
      },
      {
        id: "sty_open",
        kind: "open",
        prompt: "What's missing from the story so far?",
        placeholder: "A character, a reason to care, a twist…",
      },
    ],
  },
  {
    id: "shop",
    place: "Market Bazaar",
    topic: "Events & shop",
    blurb: "The Festival of Sparks and its shop.",
    questions: [
      {
        id: "shp_prices",
        kind: "rating",
        prompt: "Shop prices feel…",
        options: ["Far too cheap", "A bit cheap", "About right", "A bit expensive", "Far too expensive"],
      },
      {
        id: "shp_event_worth",
        kind: "rating",
        prompt: "How worth it were the event rewards?",
        options: ["Not worth it", "Barely", "Okay", "Worth it", "Very worth it"],
      },
      {
        id: "shp_least",
        kind: "choice",
        prompt: "Which event reward feels least worth the effort?",
        options: ["Lantern skins", "Glimmer bundles", "Crafting materials", "Character tokens"],
      },
      {
        id: "shp_open",
        kind: "open",
        prompt: "What, if anything, would make you spend money?",
        placeholder: "A specific item, a price, a bundle…",
      },
    ],
  },
];

export const MODULE_IDS: ModuleId[] = MODULES.map((m) => m.id);

export function getModule(id: ModuleId): ModuleDef {
  const m = MODULES.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown module ${id}`);
  return m;
}

/** Latin-square rotation so no module is always last. */
export function rotatedOrder(n: number): ModuleId[] {
  const k = ((n % MODULE_IDS.length) + MODULE_IDS.length) % MODULE_IDS.length;
  return [...MODULE_IDS.slice(k), ...MODULE_IDS.slice(0, k)];
}

// Money-shot metric: "Overall, how would you rate Level 2?" (1–5)
export const LEVEL2_RATING_ID = "lvl_l2_overall";
export const LEVEL2_DIFFICULTY_ID = "lvl_l2_difficulty";
export const LEVEL2_FINE_THRESHOLD = 3.5; // mean >= 3.5 => "Looks fine"
