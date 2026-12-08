"use client";

// The 4 questions after a run, one at a time: two 1-5 scales, then two charts (how
// hard each part was, how much it was enjoyed). Used by /playtest and the home screen.

import { useState } from "react";
import { EASE_LABELS, ENJOY_LABELS, QUESTIONS } from "@/lib/playtest/questions";
import type { SectionId, StatedAnswers } from "@/lib/playtest/types";
import SectionChart, { type Ratings } from "./SectionChart";

export type Answers = Omit<StatedAnswers, "answerMs">;

const ADVANCE_MS = 280; // pause after picking an answer, so the choice registers before the next question

export default function Questions({ reached, sending, onSubmit }: { reached: SectionId[]; sending: boolean; onSubmit: (a: Answers) => void }) {
  const [step, setStep] = useState(0);
  const [ease, setEase] = useState<number | null>(null);
  const [enjoy, setEnjoy] = useState<number | null>(null);
  const [difficulty, setDifficulty] = useState<Ratings>({});
  const [sections, setSections] = useState<Ratings>({});
  // Parts they never got to are optional
  const unrated = (r: Ratings) => reached.filter((id) => r[id] === undefined).length;
  const missing = step === 2 ? unrated(difficulty) : step === 3 ? unrated(sections) : 0;
  const answered = step === 0 ? ease !== null : step === 1 ? enjoy !== null : missing === 0;
  const complete = ease !== null && enjoy !== null && unrated(difficulty) === 0 && unrated(sections) === 0;

  function pick(set: (v: number) => void, v: number) {
    const from = step;
    set(v);
    window.setTimeout(() => setStep((s) => (s === from ? from + 1 : s)), ADVANCE_MS);
  }

  const nav = "rounded-full border border-slate-300 px-5 py-2.5 text-sm text-slate-700 hover:bg-slate-50";

  return (
    <div className="space-y-4 text-left">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-amber-800">Question {step + 1} of 4</p>
        <div className="flex gap-1.5" aria-hidden>
          {QUESTIONS.map((_, i) => (
            <span key={i} className={`h-2 w-6 rounded-full transition ${i <= step ? "bg-amber-400" : "bg-slate-200"}`} />
          ))}
        </div>
      </div>

      <div key={step} className="animate-[fadein_.2s_ease-out]">
        {step === 0 && <Scale prompt={QUESTIONS[0].prompt} labels={EASE_LABELS} value={ease} onChange={(v) => pick(setEase, v)} />}
        {step === 1 && <Scale prompt={QUESTIONS[1].prompt} labels={ENJOY_LABELS} value={enjoy} onChange={(v) => pick(setEnjoy, v)} />}
        {step >= 2 && (
          <fieldset>
            <legend className="mb-1 w-full text-center text-lg font-semibold text-slate-900">{QUESTIONS[step].prompt}</legend>
            {step === 2 ? (
              <SectionChart kind="hard" values={difficulty} reached={reached} onChange={(id, v) => setDifficulty((s) => ({ ...s, [id]: v }))} />
            ) : (
              <SectionChart kind="enjoy" values={sections} reached={reached} onChange={(id, v) => setSections((s) => ({ ...s, [id]: v }))} />
            )}
          </fieldset>
        )}
      </div>

      <div className="flex items-center gap-3">
        <button type="button" onClick={() => setStep((s) => s - 1)} disabled={step === 0 || sending} className={`${nav} disabled:invisible`}>
          Back
        </button>
        {step < 3 ? (
          <button type="button" onClick={() => setStep((s) => s + 1)} disabled={!answered} className={`ml-auto ${nav} ${step < 2 ? "disabled:invisible" : "disabled:opacity-60"}`}>
            {missing > 0 ? `Rate ${missing} more ${missing === 1 ? "part" : "parts"}` : "Next"}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onSubmit({ ease: ease!, enjoy: enjoy!, difficulty, sections })}
            disabled={sending || !complete}
            className="ml-auto flex-1 rounded-full bg-amber-400 py-3 font-semibold text-amber-950 transition hover:bg-amber-300 disabled:opacity-50"
          >
            {sending ? "Sending…" : missing > 0 ? `Rate ${missing} more ${missing === 1 ? "part" : "parts"}` : "Finish"}
          </button>
        )}
      </div>
    </div>
  );
}

/** 1-5 scale: five big buttons in a row, each with its number and label. */
function Scale({ prompt, labels, value, onChange }: { prompt: string; labels: string[]; value: number | null; onChange: (v: number) => void }) {
  return (
    <fieldset>
      <legend className="mb-3 text-lg font-semibold text-slate-900">{prompt}</legend>
      <div className="grid grid-cols-5 gap-2">
        {labels.map((label, i) => {
          const v = i + 1;
          const on = value === v;
          return (
            <button
              key={label}
              type="button"
              onClick={() => onChange(v)}
              aria-pressed={on}
              className={`flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border-2 px-1 py-2 text-center transition ${
                on ? "border-amber-500 bg-amber-100 text-amber-950" : "border-slate-200 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50"
              }`}
            >
              <span className="font-display text-xl font-bold">{v}</span>
              <span className="text-[11px] leading-tight">{label}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
