"use client";

import { useState } from "react";
import type { AnswerValue, Question } from "@/lib/types";

// One question per screen, big tap targets (variant B).
export default function QuestionCard({
  question,
  onAnswer,
}: {
  question: Question;
  onAnswer: (value: AnswerValue) => void;
}) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<AnswerValue | null>(null);

  const choose = (v: AnswerValue) => {
    if (picked !== null) return;
    setPicked(v);
    setTimeout(() => onAnswer(v), 120); // let the selection state show
  };

  if (question.kind === "open") {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold leading-snug text-slate-50">{question.prompt}</h2>
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={question.placeholder}
          rows={5}
          maxLength={2000}
          className="w-full resize-none rounded-2xl border border-night-600 bg-night-800/80 p-4 text-base text-slate-100 placeholder:text-slate-500 focus:border-gold/70 focus:outline-none"
        />
        <button
          disabled={text.trim().length === 0}
          onClick={() => onAnswer(text.trim())}
          className="rounded-full bg-gold py-3.5 font-semibold text-night-950 transition disabled:opacity-30"
        >
          Continue
        </button>
      </div>
    );
  }

  const isScale = question.kind === "rating" || question.kind === "attention";
  const options = question.options ?? [];

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold leading-snug text-slate-50">{question.prompt}</h2>
      <div className="flex flex-col gap-2.5">
        {options.map((label, i) => {
          const value: AnswerValue = isScale ? i + 1 : label;
          const selected = picked === value;
          return (
            <button
              key={label}
              onClick={() => choose(value)}
              className={`flex items-center gap-3 rounded-2xl border px-4 py-3.5 text-left text-base transition active:scale-[0.98] ${
                selected
                  ? "border-gold bg-gold/15 text-gold-soft"
                  : "border-night-600 bg-night-800/70 text-slate-200 hover:border-gold/50"
              }`}
            >
              {isScale && (
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                    selected ? "bg-gold text-night-950" : "bg-night-700 text-slate-400"
                  }`}
                >
                  {i + 1}
                </span>
              )}
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
