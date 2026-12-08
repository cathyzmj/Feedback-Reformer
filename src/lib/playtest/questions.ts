// The 4 questions shown after the level. Shared by the game pages and the
// monitor (to print answers in words).

import type { EventType, HardestPart, NodeId, SectionId } from "./types";

export const EASE_LABELS = ["Very hard", "Hard", "OK", "Easy", "Very easy"]; // 1-5
export const ENJOY_LABELS = ["Not at all", "Not much", "It was OK", "Quite a lot", "Loved it"]; // 1-5

/** The parts of the level, in the order players meet them. `after` = the event that starts the part. */
export const SECTIONS: { id: SectionId; label: string; short: string; node: NodeId; after: EventType | null }[] = [
  { id: "crate", label: "Finding the crate", short: "Find crate", node: "discovery", after: null },
  { id: "push", label: "Pushing the crate", short: "Push crate", node: "affordance", after: "crate_found" },
  { id: "cross", label: "Crossing the gap", short: "Cross gap", node: "mechanics", after: "plate_on" },
  { id: "star", label: "Reaching the star", short: "Reach star", node: "progression", after: "island_reached" },
];

export const reachedSections = (events: { type: EventType }[]): SectionId[] =>
  SECTIONS.filter((s) => s.after === null || events.some((e) => e.type === s.after)).map((s) => s.id);

/** -5..+5 with its sign, for printing. */
export const signed = (n: number, digits = 0) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(digits)}`;

// Asked before the chart replaced it; kept to print older runs
export const HARDEST_LABELS: Record<HardestPart, string> = {
  crate: "Finding the crate",
  push: "Working out the crate could be pushed",
  cross: "Getting across the gap",
  star: "Reaching the star",
  nothing: "Nothing, it was all clear",
};

export const QUESTIONS = [
  { id: "ease", prompt: "How easy was it to figure out what to do?" },
  { id: "enjoy", prompt: "Overall, how much did you enjoy this level?" },
  { id: "difficulty", prompt: "Which part was hardest?" },
  { id: "sections", prompt: "How much did you enjoy each part?" },
] as const;
