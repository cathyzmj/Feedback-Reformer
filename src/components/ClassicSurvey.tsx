"use client";

import { useEffect, useRef, useState } from "react";
import { BETA_RECAP, CURRENCY, GAME_NAME, MODULE_REWARD, MODULES } from "@/lib/survey";
import type { AnswerValue, ModuleAnswer, Question } from "@/lib/types";
import { useAssignment } from "./useAssignment";

// Variant A (control): the "before". One long page, reward only at the very end,
// nothing saved if the player leaves. Deliberately plain.
export default function ClassicSurvey() {
  const { assignment, error } = useAssignment("A");
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const timings = useRef<Record<string, number>>({});
  const lastInteraction = useRef<number>(0);
  const [status, setStatus] = useState<"filling" | "sending" | "done" | "error">("filling");

  useEffect(() => {
    lastInteraction.current = performance.now(); // page shown = start of question 1
  }, []);

  const allQuestions = MODULES.flatMap((m) => m.questions);
  const answeredCount = allQuestions.filter((q) => answers[q.id] !== undefined && answers[q.id] !== "").length;
  const complete = answeredCount === allQuestions.length;

  // `at` is the input event's timeStamp (same clock as performance.now())
  function set(q: Question, v: AnswerValue, at: number) {
    const now = at;
    if (timings.current[q.id] === undefined) {
      // time since the previous interaction (or page load) = time spent on this question
      timings.current[q.id] = Math.round(now - lastInteraction.current);
    }
    lastInteraction.current = now;
    setAnswers((a) => ({ ...a, [q.id]: v }));
  }

  async function submit() {
    if (!assignment || !complete) return;
    setStatus("sending");
    const modules: ModuleAnswer[] = MODULES.map((m) => ({
      moduleId: m.id,
      answers: Object.fromEntries(m.questions.map((q) => [q.id, answers[q.id]])),
      timingsMs: Object.fromEntries(m.questions.map((q) => [q.id, timings.current[q.id] ?? 0])),
      completedAt: new Date().toISOString(),
    }));
    const res = await fetch("/api/save-module", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ responseId: assignment.responseId, modules }),
    });
    setStatus(res.ok ? "done" : "error");
  }

  if (status === "done") {
    return (
      <main className="flex flex-1 items-center justify-center bg-white p-8 text-slate-800">
        <div className="max-w-md text-center">
          <h1 className="text-2xl font-bold">Thank you!</h1>
          <p className="mt-2">
            Your reward of {MODULE_REWARD * MODULES.length} {CURRENCY} will be sent to your in-game mailbox.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 bg-slate-100 text-slate-800">
      <div className="mx-auto max-w-xl bg-white px-5 py-8 shadow-sm">
        <h1 className="text-2xl font-bold">{GAME_NAME} Beta Feedback Survey</h1>
        <p className="mt-2 text-sm text-slate-600">
          Please answer all {allQuestions.length} questions. Your reward ({MODULE_REWARD * MODULES.length} {CURRENCY}) is
          sent after you submit.
        </p>
        <ul className="mt-3 list-disc pl-5 text-sm text-slate-500">
          {BETA_RECAP.map((l) => <li key={l}>{l}</li>)}
        </ul>
        {error && <p className="mt-4 text-red-600">Couldn&apos;t start: {error}</p>}

        {MODULES.map((m) => (
          <section key={m.id} className="mt-8">
            <h2 className="border-b border-slate-200 pb-1 text-lg font-semibold">{m.topic}</h2>
            {m.questions.map((q, i) => (
              <div key={q.id} className="mt-5">
                <p className="text-sm font-medium">{i + 1}. {q.prompt}</p>
                {q.kind === "open" ? (
                  <textarea
                    rows={3}
                    maxLength={2000}
                    className="mt-2 w-full rounded border border-slate-300 p-2 text-sm"
                    value={String(answers[q.id] ?? "")}
                    onChange={(e) => set(q, e.target.value, e.timeStamp)}
                  />
                ) : (
                  <div className="mt-2 flex flex-col gap-1">
                    {(q.options ?? []).map((label, idx) => {
                      const value: AnswerValue = q.kind === "choice" ? label : idx + 1;
                      return (
                        <label key={label} className="flex items-center gap-2 text-sm">
                          <input
                            type="radio"
                            name={q.id}
                            checked={answers[q.id] === value}
                            onChange={(e) => set(q, value, e.timeStamp)}
                          />
                          {label}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </section>
        ))}

        <div className="mt-10 border-t border-slate-200 pt-5">
          <p className="mb-3 text-sm text-slate-500">{answeredCount} / {allQuestions.length} answered</p>
          <button
            disabled={!complete || status === "sending" || !assignment}
            onClick={submit}
            className="w-full rounded bg-slate-800 py-3 font-semibold text-white disabled:opacity-40"
          >
            {status === "sending" ? "Submitting…" : "Submit and claim reward"}
          </button>
          {status === "error" && <p className="mt-2 text-sm text-red-600">Submit failed, please try again.</p>}
        </div>
      </div>
    </main>
  );
}
