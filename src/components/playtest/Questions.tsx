"use client";

// The 2 rating charts after a run, one at a time: how hard each part was, then how
// much it was enjoyed. Used by /playtest and the home screen.

import { useState } from "react";
import { QUESTIONS } from "@/lib/playtest/questions";
import type { SectionId, StatedAnswers } from "@/lib/playtest/types";
import SectionChart, { type Ratings } from "./SectionChart";

export type Answers = Omit<StatedAnswers, "answerMs">;

export default function Questions({ reached, sending, onSubmit }: { reached: SectionId[]; sending: boolean; onSubmit: (a: Answers) => void }) {
  const [step, setStep] = useState(0);
  const [difficulty, setDifficulty] = useState<Ratings>({});
  const [sections, setSections] = useState<Ratings>({});
  // Parts they never got to are optional
  const unrated = (r: Ratings) => reached.filter((id) => r[id] === undefined).length;
  const missing = unrated(step === 0 ? difficulty : sections);
  const left = `Rate ${missing} more ${missing === 1 ? "part" : "parts"}`;

  const nav = "rounded-full border border-slate-300 px-5 py-2.5 text-sm text-slate-700 hover:bg-slate-50";

  return (
    <div className="space-y-4 text-left">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-amber-800">Question {step + 1} of 2</p>
        <div className="flex gap-1.5" aria-hidden>
          {QUESTIONS.map((q, i) => (
            <span key={q.id} className={`h-2 w-6 rounded-full transition ${i <= step ? "bg-amber-400" : "bg-slate-200"}`} />
          ))}
        </div>
      </div>

      <fieldset key={step} className="animate-[fadein_.2s_ease-out]">
        <legend className="mb-1 w-full text-center text-lg font-semibold text-slate-900">{QUESTIONS[step].prompt}</legend>
        {step === 0 ? (
          <SectionChart kind="hard" values={difficulty} reached={reached} onChange={(id, v) => setDifficulty((s) => ({ ...s, [id]: v }))} />
        ) : (
          <SectionChart kind="enjoy" values={sections} reached={reached} onChange={(id, v) => setSections((s) => ({ ...s, [id]: v }))} />
        )}
      </fieldset>

      <div className="flex items-center gap-3">
        <button type="button" onClick={() => setStep(0)} disabled={step === 0 || sending} className={`${nav} disabled:invisible`}>
          Back
        </button>
        {step === 0 ? (
          <button type="button" onClick={() => setStep(1)} disabled={missing > 0} className={`ml-auto ${nav} disabled:opacity-60`}>
            {missing > 0 ? left : "Next"}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onSubmit({ difficulty, sections })}
            disabled={sending || missing > 0}
            className="ml-auto flex-1 rounded-full bg-amber-400 py-3 font-semibold text-amber-950 transition hover:bg-amber-300 disabled:opacity-50"
          >
            {sending ? "Sending…" : missing > 0 ? left : "Finish"}
          </button>
        )}
      </div>
    </div>
  );
}
