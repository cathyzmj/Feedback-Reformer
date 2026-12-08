// The 3 multiple-choice questions shown after the level. Shared by the game
// page and the monitor (to print answers in words).

import type { HardestPart } from "./types";

export const EASE_LABELS = ["Very hard", "Hard", "OK", "Easy", "Very easy"]; // 1-5
export const REPLAY_LABELS = ["Definitely not", "Probably not", "Not sure", "Probably", "Definitely"]; // 1-5
export const HARDEST_LABELS: Record<HardestPart, string> = {
  crate: "Finding the crate",
  push: "Working out the crate could be pushed",
  cross: "Getting across the gap",
  star: "Reaching the star",
  nothing: "Nothing, it was all clear",
};

export const QUESTIONS = [
  { id: "ease", prompt: "How easy was it to work out what to do?" },
  { id: "hardest", prompt: "Which part was hardest?" },
  { id: "replay", prompt: "Would you play more levels like this?" },
] as const;
