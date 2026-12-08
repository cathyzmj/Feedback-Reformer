// Plain words for the monitor. Badge codes stay in the data; people read these.

import type { BadgeType, EventType } from "@/lib/playtest/types";

export const BADGE_LABELS: Record<BadgeType, string> = {
  CAMERA_PAN_LOOP: "Lost looking for the crate",
  LOW_AFFORDANCE: "Unsure the crate moves",
  GEOMETRY_SNAG: "Snagged on a step",
  CAUSAL_DISCONNECT: "Missed the bridge rising",
  FAST_PROGRESSION: "Quick step",
};

export const EVENT_LABELS: Record<Exclude<EventType, "start">, string> = {
  crate_found: "found the crate",
  push_start: "started pushing",
  plate_on: "pressed the plate",
  island_reached: "crossed the bridge",
  star: "reached the star",
  fall: "fell into the gap",
  interact_miss: "clicked, nothing happened",
  quit: "gave up",
  timeout: "ran out of demo time",
};

export const fetcher = (url: string) => fetch(url).then((r) => r.json());
export const secs = (ms: number | null | undefined) => (ms == null ? "–" : `${(ms / 1000).toFixed(1)}s`);
export const pct = (x: number) => `${Math.round(x * 100)}%`;
