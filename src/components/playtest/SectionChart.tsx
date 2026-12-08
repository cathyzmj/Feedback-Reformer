"use client";

// A bar chart you drag, one bar per part of the level. Used twice: how hard each part
// was (0 to 5), and how much it was enjoyed (-5 to +5). Mouse, touch and keyboard:
// up/down changes the selected bar, left/right moves between bars.

import { useRef } from "react";
import { SECTIONS, signed } from "@/lib/playtest/questions";
import type { SectionId } from "@/lib/playtest/types";

export type Ratings = Partial<Record<SectionId, number>>;

type Mood = "waiting" | "crying" | "sad" | "neutral" | "happy" | "delighted";

const KINDS = {
  enjoy: {
    name: "Enjoyment",
    min: -5,
    max: 5,
    ticks: [5, 0, -5],
    hint: "+5 very happy, 0 neutral, −5 very unhappy.",
    print: (v: number) => signed(v),
    mood: (v: number): Mood => (v >= 3 ? "delighted" : v > 0 ? "happy" : v === 0 ? "neutral" : v > -3 ? "sad" : "crying"),
    words: (v: number) => (v >= 3 ? "very happy" : v > 0 ? "happy" : v === 0 ? "neutral" : v > -3 ? "unhappy" : "very unhappy"),
  },
  hard: {
    name: "Difficulty",
    min: 0,
    max: 5,
    ticks: [5, 0],
    hint: "0 not hard, 5 very hard.",
    print: (v: number) => String(v),
    mood: (v: number): Mood => (["delighted", "happy", "happy", "neutral", "sad", "crying"] as const)[v],
    words: (v: number) => ["not hard", "a little hard", "a bit hard", "fairly hard", "hard", "very hard"][v],
  },
};

export default function SectionChart({
  kind,
  values,
  reached,
  onChange,
}: {
  kind: keyof typeof KINDS;
  values: Ratings;
  reached: SectionId[];
  onChange: (id: SectionId, v: number) => void;
}) {
  const { name, min, max, ticks, hint, print, mood: moodFor, words } = KINDS[kind];
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const at = (v: number) => ((max - v) / (max - min)) * 100; // % from the top of the track
  const bars = useRef<(HTMLDivElement | null)[]>([]);
  const tracks = useRef<(HTMLDivElement | null)[]>([]);

  function drag(i: number, clientY: number) {
    const r = tracks.current[i]!.getBoundingClientRect(); // top edge = max, bottom edge = min
    onChange(SECTIONS[i].id, clamp(Math.round(max - ((clientY - r.top) / r.height) * (max - min))) || 0);
  }

  function onKey(i: number, e: React.KeyboardEvent) {
    const id = SECTIONS[i].id;
    const v = values[id] ?? 0;
    const next = { ArrowUp: clamp(v + 1), ArrowDown: clamp(v - 1), Home: max, End: min, Enter: v, " ": v, "0": 0 }[e.key];
    if (next !== undefined) onChange(id, next);
    else if (e.key === "ArrowLeft") bars.current[Math.max(0, i - 1)]?.focus();
    else if (e.key === "ArrowRight") bars.current[Math.min(SECTIONS.length - 1, i + 1)]?.focus();
    else return;
    e.preventDefault();
  }

  return (
    <div className="select-none">
      <p className="mb-2 text-center text-xs text-slate-500">
        Drag each bar up or down<span className="pointer-coarse:hidden">, or use the arrow keys</span>. {hint}
      </p>

      <div className="flex rounded-2xl border-2 border-amber-100 bg-gradient-to-b from-amber-50 via-white to-sky-50 px-1 pb-2">
        {/* y axis */}
        <div aria-hidden className="relative mt-8 mb-auto h-40 w-6 shrink-0 font-mono text-[11px] text-slate-500 [@media(max-height:560px)]:h-24">
          {ticks.map((t) => (
            <span key={t} className="absolute right-1 -translate-y-1/2" style={{ top: `${at(t)}%` }}>
              {print(t)}
            </span>
          ))}
        </div>

        {SECTIONS.map((s, i) => {
          const v = values[s.id];
          const mood: Mood = v === undefined ? "waiting" : moodFor(v);
          const n = v ?? 0;
          const tip = `${at(n)}%`;
          return (
            <div key={s.id} className="flex min-w-0 flex-1 flex-col items-center">
              <div
                ref={(el) => {
                  bars.current[i] = el;
                }}
                role="slider"
                tabIndex={0}
                aria-label={`${name}: ${s.label}`}
                aria-orientation="vertical"
                aria-valuemin={min}
                aria-valuemax={max}
                aria-valuenow={n}
                aria-valuetext={v === undefined ? "not rated yet" : `${print(v)}, ${words(v)}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.focus();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag(i, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(i, e.clientY);
                }}
                onKeyDown={(e) => onKey(i, e)}
                className="w-full cursor-ns-resize touch-none rounded-xl py-8 outline-none focus-visible:bg-amber-100/60 focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                <div
                  ref={(el) => {
                    tracks.current[i] = el;
                  }}
                  className="relative h-40 [@media(max-height:560px)]:h-24"
                >
                  <span className="absolute inset-x-0 top-0 border-t border-dashed border-slate-200" />
                  <span className="absolute inset-x-0 bottom-0 border-t border-dashed border-slate-200" />
                  <span className="absolute inset-x-0 border-t-2 border-slate-300" style={{ top: `${at(0)}%` }} />
                  <span
                    className={`absolute left-1/2 w-7 -translate-x-1/2 ${
                      n < 0
                        ? "rounded-b-lg bg-gradient-to-b from-sky-200 to-sky-400"
                        : `rounded-t-lg bg-gradient-to-t from-amber-200 ${kind === "hard" ? "to-orange-400" : "to-amber-400"}`
                    }`}
                    style={{ top: `${Math.min(at(n), at(0))}%`, height: `${Math.abs(at(n) - at(0))}%` }}
                  />
                  <Star top={tip} faded={v === undefined} />
                  <span
                    className={`absolute left-1/2 -translate-x-1/2 text-sm font-bold tabular-nums ${v === undefined ? "text-slate-400" : n < 0 ? "text-sky-800" : "text-amber-800"}`}
                    style={{ top: `calc(${tip} ${n < 0 ? "+ 13px" : "- 32px"})` }}
                  >
                    {v === undefined ? "?" : print(v)}
                  </span>
                </div>
              </div>
              <Mascot key={mood} mood={mood} />
              <p aria-hidden className="mt-1 px-0.5 text-center text-[11px] font-semibold leading-tight text-slate-700">{s.label}</p>
              {!reached.includes(s.id) && <p className="text-center text-[10px] leading-tight text-slate-400">didn&apos;t get there</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Star({ top, faded }: { top: string; faded: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={`absolute left-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 drop-shadow-sm ${faded ? "opacity-60" : ""}`} style={{ top }}>
      <path d="M12 2.5l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4-5.7-3.2-5.7 3.2 1.2-6.4-4.7-4.4 6.4-.8z" fill="#ffd23f" stroke="#d99a06" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

/** A little sprout-headed buddy of our own; its face follows the score. */
function Mascot({ mood }: { mood: Mood }) {
  const sad = mood === "sad" || mood === "crying";
  const line = { fill: "none", stroke: "#5b4300", strokeWidth: 2, strokeLinecap: "round" } as const;
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="h-11 w-11 motion-safe:animate-[fadein_.2s_ease-out]">
      <path d="M24 13V8" stroke="#5f8f3a" strokeWidth="2" strokeLinecap="round" />
      <path d={sad ? "M24 8c4-2 9 0 9 5-4 1-8-1-9-5z" : "M24 8c0-5 4-7 9-6-1 4-4 7-9 6z"} fill="#9ed36a" />
      <ellipse cx="24" cy="29" rx="19" ry="17" fill={sad ? "#eef5ff" : "#fff6cc"} stroke={sad ? "#7aa7d9" : "#e0a100"} strokeWidth="2.5" />
      {!sad && (
        <>
          <ellipse cx="12.5" cy="32" rx="3.2" ry="2" fill="#ffb4a2" />
          <ellipse cx="35.5" cy="32" rx="3.2" ry="2" fill="#ffb4a2" />
        </>
      )}
      {mood === "delighted" ? (
        <>
          <path d="M13 26q3.5-5 7 0M28 26q3.5-5 7 0" {...line} />
          <path d="M17 32q7 11 14 0z" fill="#5b4300" />
        </>
      ) : mood === "crying" ? (
        <>
          <path d="M14 23l5 3-5 3M34 23l-5 3 5 3" {...line} />
          <path d="M18 39q6-6 12 0" {...line} />
          <path d="M13 31q-4 6 0 8 4-2 0-8z" fill="#5aa9f0" />
        </>
      ) : (
        <>
          <circle cx="17" cy="26" r="2.4" fill="#5b4300" />
          <circle cx="31" cy="26" r="2.4" fill="#5b4300" />
          {mood === "happy" && <path d="M18 34q6 6 12 0" {...line} />}
          {mood === "neutral" && <path d="M19 36h10" {...line} />}
          {mood === "sad" && <path d="M18 38q6-5 12 0M13 21l6-2M35 21l-6-2" {...line} />}
          {mood === "waiting" && <circle cx="24" cy="36" r="2.6" {...line} />}
        </>
      )}
    </svg>
  );
}
