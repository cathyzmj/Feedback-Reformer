"use client";

// A full recording in a dialog, opened from a tile, a feed line or a fix.

import { useEffect, useRef } from "react";
import { FRICTION } from "@/lib/playtest/detect";
import { EASE_LABELS, ENJOY_LABELS, HARDEST_LABELS, SECTIONS, signed } from "@/lib/playtest/questions";
import type { RunSummary } from "@/lib/playtest/types";
import { secs } from "./labels";
import PixelReplay from "./PixelReplay";

const frictionCount = (r: RunSummary) => r.analysis?.badges.filter((b) => FRICTION.includes(b.type)).length ?? 0;

export default function ReplayDialog({ run, id, startAt, live, onClose }: { run: RunSummary | null; id: string; startAt: number; live: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="m-auto max-h-[92dvh] w-[min(860px,94vw)] overflow-y-auto rounded-2xl border border-line bg-surface p-0 text-ink backdrop:bg-ink/50"
    >
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <p className="font-semibold">
            Recording · build {run?.variant ?? ""} · {run?.source === "real" ? "real player" : "simulated player"}
          </p>
          <button onClick={onClose} className="rounded-full border border-line px-3 py-1 text-sm hover:border-gold">
            Close
          </button>
        </div>
        <PixelReplay key={`${id}-${startAt}`} runId={id} live={live} startAt={startAt} />
        {run && <SaidDid run={run} />}
      </div>
    </dialog>
  );
}

function SaidDid({ run }: { run: RunSummary }) {
  const a = run.analysis;
  if (!a) return null;
  const n = frictionCount(run);
  return (
    <div className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      <div>
        <p className="text-slate-600">Said</p>
        {run.answers ? (
          <>
            {run.answers.ease !== undefined && (
              <p className="mt-0.5 text-slate-900">
                &ldquo;{EASE_LABELS[run.answers.ease - 1]}&rdquo;
                {run.answers.enjoy ? `, enjoyed it: ${ENJOY_LABELS[run.answers.enjoy - 1].toLowerCase()}` : ""}
                {run.answers.hardest ? `, hardest part: ${HARDEST_LABELS[run.answers.hardest].toLowerCase()}` : ""}
              </p>
            )}
            {(
              [
                ["Hard (0–5)", run.answers.difficulty, String],
                ["Enjoyed", run.answers.sections, signed],
              ] as const
            ).map(
              ([title, values, print]) =>
                values && (
                  <p key={title} className="mt-0.5 text-slate-600">
                    {title}:{" "}
                    {SECTIONS.filter((x) => values[x.id] !== undefined)
                      .map((x) => `${x.short} ${print(values[x.id]!)}`)
                      .join(" · ")}
                  </p>
                ),
            )}
          </>
        ) : (
          <p className="mt-0.5 text-slate-500">{run.live ? "Still playing" : "No answers"}</p>
        )}
      </div>
      <div>
        <p className="text-slate-600">Did</p>
        <p className="mt-0.5 text-slate-900">
          {a.completed ? `Cleared in ${secs(a.durationMs)}` : "Didn't finish"}, {n} issue{n === 1 ? "" : "s"}
          {a.falls ? `, ${a.falls} fall${a.falls === 1 ? "" : "s"}` : ""}
        </p>
      </div>
      {a.flags.length > 0 && (
        <p className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-bad sm:col-span-2">
          Flagged: {a.flags.join("; ")}. Left out of the clean ratings.
        </p>
      )}
    </div>
  );
}
