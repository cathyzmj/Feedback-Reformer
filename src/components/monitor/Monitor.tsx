"use client";

// Studio monitor. Reads /api/playtest/stats every 2 s. Laid out in demo order:
// watch the run (with detection tags) → what the data says → top 3 fixes → recommendation.

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import useSWR from "swr";
import { FRICTION } from "@/lib/playtest/detect";
import { EASE_LABELS, HARDEST_LABELS } from "@/lib/playtest/questions";
import type { FixesSource, PlaytestStats, RunSummary } from "@/lib/playtest/types";
import PixelReplay from "./PixelReplay";

type Source = "all" | "sim" | "real";
const fetcher = (url: string) => fetch(url).then((r) => r.json());
const secs = (ms: number | null | undefined) => (ms == null ? "–" : `${(ms / 1000).toFixed(1)}s`);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const NODE_LABELS = { discovery: "Find crate", affordance: "Start pushing", mechanics: "Plate → cross", progression: "Reach star" } as const;
const frictionCount = (r: RunSummary) => r.analysis?.badges.filter((b) => FRICTION.includes(b.type)).length ?? 0;

export default function Monitor() {
  const [source, setSource] = useState<Source>("all");
  const [picked, setPicked] = useState<string | null>(null);
  const [adminKey, setAdminKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: stats, mutate } = useSWR<PlaytestStats>(`/api/playtest/stats?source=${source}`, fetcher, { refreshInterval: 2000 });

  useEffect(() => {
    const k = new URLSearchParams(location.search).get("key");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (k) setAdminKey(k);
  }, []);

  async function admin(body: object, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/playtest", {
        method: "POST",
        headers: { "content-type": "application/json", ...(adminKey ? { "x-admin-key": adminKey } : {}) },
        body: JSON.stringify(body),
      });
      if (res.status === 401) window.alert("Admin key needed: open /monitor?key=YOUR_KEY");
      await mutate();
    } finally {
      setBusy(false);
    }
  }

  // Follow a live player automatically unless someone picked a run
  const selectedId = picked ?? stats?.liveRunId ?? stats?.runs.find((r) => !r.live)?.id ?? null;
  const selected = stats?.runs.find((r) => r.id === selectedId) ?? null;
  const isLive = !!selected?.live && selected.id === stats?.liveRunId;

  return (
    <main className="mx-auto w-full max-w-7xl space-y-14 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-gold-soft">Feedbacker</h1>
          <p className="text-sm text-slate-400">Skyward Courtyard · A has no hints, B adds hints and a ramp</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <div className="flex rounded-full border border-night-600 p-0.5" role="group" aria-label="Which runs to include">
            {(["all", "sim", "real"] as Source[]).map((s) => (
              <button
                key={s}
                onClick={() => setSource(s)}
                aria-pressed={source === s}
                className={`rounded-full px-3 py-1 ${source === s ? "bg-night-600 text-gold-soft" : "text-slate-400 hover:text-white"}`}
              >
                {s === "all" ? "All" : s === "sim" ? "Simulated" : "Real"}
              </button>
            ))}
          </div>
          <details className="relative">
            <summary className="cursor-pointer list-none rounded-full px-3 py-1 text-slate-400 hover:text-white">Data</summary>
            <div className="absolute right-0 z-10 mt-2 w-52 space-y-1 rounded-xl border border-night-600 bg-night-800 p-2 shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
              <button disabled={busy} onClick={() => admin({ action: "simulate", n: 200 })} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-night-700 disabled:opacity-50">
                Seed 200 simulated players
              </button>
              <button
                disabled={busy}
                onClick={() => admin({ action: "reset", source: "real" }, "Delete all real player runs?")}
                className="block w-full rounded-lg px-3 py-2 text-left text-bad hover:bg-night-700 disabled:opacity-50"
              >
                Delete real runs
              </button>
              {stats && <p className="px-3 pt-1 text-xs text-slate-500">Stored in {stats.store === "local" ? "a local file" : "Supabase"}</p>}
            </div>
          </details>
          <Link href="/playtest" className="rounded-full bg-gold px-4 py-1.5 font-semibold text-night-950 hover:bg-gold-soft">
            Play the level
          </Link>
        </div>
      </header>

      {!stats ? (
        <p className="py-20 text-center text-slate-400">Loading…</p>
      ) : stats.totals.runs === 0 && !stats.liveRunId ? (
        <div className="rounded-2xl border border-dashed border-night-600 py-20 text-center">
          <p className="text-lg text-slate-200">No runs yet</p>
          <p className="mt-1 text-sm text-slate-400">Play the level, or open Data to add 200 simulated players.</p>
        </div>
      ) : (
        <>
          <Section title="Watch the run">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <div className="min-w-0 space-y-4">
                {selectedId ? <PixelReplay key={selectedId} runId={selectedId} live={isLive} /> : null}
                {selected && <SaidDid run={selected} />}
              </div>
              <RunList runs={stats.runs} selectedId={selectedId} liveId={stats.liveRunId} onPick={setPicked} following={picked === null} />
            </div>
          </Section>

          <Section title="What the data says">
            <ABLine stats={stats} />
            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="min-w-0">
                <p className="mb-3 text-sm text-slate-300">Seconds spent on each step</p>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart
                    data={(Object.keys(NODE_LABELS) as (keyof typeof NODE_LABELS)[]).map((k) => ({
                      step: NODE_LABELS[k],
                      A: +((stats.variants.A.avgNodeMs[k] ?? 0) / 1000).toFixed(1),
                      B: +((stats.variants.B.avgNodeMs[k] ?? 0) / 1000).toFixed(1),
                    }))}
                  >
                    <CartesianGrid stroke="#1c2642" vertical={false} />
                    <XAxis dataKey="step" stroke="#94a3b8" fontSize={12} tickLine={false} />
                    <YAxis stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} width={28} />
                    <Tooltip cursor={{ fill: "#1c2642" }} contentStyle={{ background: "#121a2f", border: "1px solid #2a3558" }} />
                    <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="A" name="A · no hints" fill="#fb7a3c" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="B" name="B · hints" fill="#2dd4bf" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <SaidVsDid stats={stats} onPick={setPicked} />
            </div>
          </Section>

          <Section title="Top 3 fixes">
            {stats.recommendations.length === 0 ? (
              <p className="text-sm text-slate-400">No problem affects more than 10% of players yet.</p>
            ) : (
              <ol className="divide-y divide-night-700 border-y border-night-700">
                {stats.recommendations.map((r, i) => (
                  <li key={i} className="grid gap-x-6 gap-y-1 py-5 sm:grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1fr)]">
                    <span className="font-display text-2xl font-bold text-gold">{i + 1}</span>
                    <div>
                      <p className="font-semibold text-slate-100">{r.title}</p>
                      <p className="mt-1 text-sm text-slate-300">{r.action}</p>
                    </div>
                    <p className="text-sm text-slate-400 sm:pt-0.5">{r.evidence}</p>
                  </li>
                ))}
              </ol>
            )}
            {stats.recommendations.length > 0 && stats.fixesBy && <FixesBy by={stats.fixesBy} />}
          </Section>

          <Section title="Recommendation">
            <div
              className={`rounded-2xl border p-6 ${
                stats.verdict.label === "Ship B" ? "border-clean/50 bg-clean/10" : stats.verdict.label === "Rework" ? "border-bad/50 bg-bad/10" : "border-warn/50 bg-warn/10"
              }`}
            >
              <p className="font-display text-3xl font-bold text-white">{stats.verdict.label}</p>
              <p className="mt-1 text-slate-200">{stats.verdict.reason}</p>
              <p className="mt-5 text-sm font-semibold text-slate-200">Next steps</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-300">
                {stats.verdict.nextSteps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </div>
          </Section>
        </>
      )}
    </main>
  );
}

/** One quiet line saying who wrote the fixes: the AI model, or the rules (and why). */
function FixesBy({ by }: { by: FixesSource }) {
  const model = by.model?.split("/").pop() ?? "AI";
  const text =
    by.source === "ai"
      ? `Written by AI (${model}) from the numbers above${by.status === "updating" ? " · updating with new runs…" : ""}. Every figure is checked against the data.`
      : by.status === "writing"
        ? `Written from rules for now · AI (${model}) is writing a new version…`
        : `Written from rules${by.note ? ` · ${by.note}` : ""}.`;
  return <p className="mt-3 text-xs text-slate-500">{text}</p>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-4 font-display text-xl font-bold text-gold-soft">{title}</h2>
      {children}
    </section>
  );
}

/** The A vs B headline numbers in one line, instead of a row of metric cards. */
function ABLine({ stats }: { stats: PlaytestStats }) {
  const { A, B } = stats.variants;
  const rows: [string, string, string][] = [
    ["Clear time", secs(A.avgDurationMs), secs(B.avgDurationMs)],
    ["Finished", pct(A.completionRate), pct(B.completionRate)],
    ["Wasted movement", pct(A.avgRedundancy), pct(B.avgRedundancy)],
  ];
  return (
    <dl className="flex flex-wrap gap-x-10 gap-y-3">
      {rows.map(([label, a, b]) => (
        <div key={label}>
          <dt className="text-sm text-slate-400">{label}</dt>
          <dd className="text-2xl font-bold tabular-nums">
            <span className="text-ember">{a}</span>
            <span className="mx-2 text-base font-normal text-slate-500">→</span>
            <span className="text-clean">{b}</span>
          </dd>
        </div>
      ))}
      <p className="self-end pb-1 text-sm text-slate-400">
        A → B, across {stats.totals.runs} finished runs
      </p>
    </dl>
  );
}

function RunList({
  runs,
  selectedId,
  liveId,
  onPick,
  following,
}: {
  runs: RunSummary[];
  selectedId: string | null;
  liveId: string | null;
  onPick: (id: string | null) => void;
  following: boolean;
}) {
  return (
    <div className="flex max-h-[560px] flex-col rounded-xl border border-night-700">
      <div className="flex items-center justify-between border-b border-night-700 px-3 py-2">
        <p className="text-sm font-semibold text-slate-200">Runs</p>
        <button onClick={() => onPick(null)} className={`flex items-center gap-1.5 text-xs ${following ? "text-clean" : "text-slate-400 hover:text-slate-200"}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${following ? "bg-clean" : "bg-slate-500"}`} />
          {following ? "Following live" : "Follow live"}
        </button>
      </div>
      <ul className="flex-1 overflow-y-auto">
        {runs.map((r) => {
          const n = frictionCount(r);
          const flagged = r.analysis && r.answers && !r.analysis.clean;
          return (
            <li key={r.id}>
              <button
                onClick={() => onPick(r.id)}
                aria-current={r.id === selectedId}
                className={`grid w-full grid-cols-[1.5rem_minmax(0,1fr)_auto_auto] items-center gap-2 px-3 py-2 text-left text-xs hover:bg-night-700 ${r.id === selectedId ? "bg-night-700" : ""}`}
              >
                <span className={`rounded text-center font-bold ${r.variant === "A" ? "bg-ember/20 text-ember" : "bg-clean/20 text-clean"}`}>{r.variant}</span>
                <span className="truncate text-slate-300">
                  {r.id === liveId ? <b className="text-bad">Live · </b> : null}
                  {r.source === "sim" ? "Simulated" : "Real player"}
                  {flagged ? <span className="ml-2 text-bad">flagged</span> : null}
                </span>
                <span className={`tabular-nums ${n ? "text-ember" : "text-slate-500"}`}>{n ? `${n} issue${n > 1 ? "s" : ""}` : "smooth"}</span>
                <span className="w-12 text-right tabular-nums text-slate-400">{secs(r.analysis?.durationMs)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SaidDid({ run }: { run: RunSummary }) {
  const a = run.analysis;
  if (!a) return null;
  const n = frictionCount(run);
  return (
    <div className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      <div>
        <p className="text-slate-400">Said</p>
        {run.answers ? (
          <p className="mt-0.5 text-slate-100">
            &ldquo;{EASE_LABELS[run.answers.ease - 1]}&rdquo;, hardest part: {HARDEST_LABELS[run.answers.hardest].toLowerCase()}
          </p>
        ) : (
          <p className="mt-0.5 text-slate-500">{run.live ? "Still playing" : "No answers"}</p>
        )}
      </div>
      <div>
        <p className="text-slate-400">Did</p>
        <p className="mt-0.5 text-slate-100">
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

function SaidVsDid({ stats, onPick }: { stats: PlaytestStats; onPick: (id: string) => void }) {
  const s = stats.saidVsDid;
  const d = stats.detection;
  const flagged = stats.runs.filter((r) => r.analysis && r.answers && !r.analysis.clean).slice(0, 3);
  const f = (x: number | null) => (x == null ? "–" : x.toFixed(1));
  return (
    <div className="min-w-0">
      <p className="mb-3 text-sm text-slate-300">&ldquo;How easy was it to work out what to do?&rdquo; (out of 5)</p>
      <dl className="grid grid-cols-3 gap-4">
        <div>
          <dd className="text-3xl font-bold tabular-nums text-slate-300">{f(s.rawEase)}</dd>
          <dt className="text-sm text-slate-400">All answers</dt>
        </div>
        <div>
          <dd className="text-3xl font-bold tabular-nums text-clean">{f(s.cleanEase)}</dd>
          <dt className="text-sm text-slate-400">Clean answers</dt>
        </div>
        <div>
          <dd className="text-3xl font-bold tabular-nums text-gold">{f(s.didEase)}</dd>
          <dt className="text-sm text-slate-400">Behaviour</dt>
        </div>
      </dl>
      <p className="mt-4 text-sm text-slate-300">
        {s.inconsistent} players said it was easy but struggled; {s.careless} rushed the questions.
        {d && d.tp + d.fn > 0 && (
          <>
            {" "}On simulated players with known answers, the flags catch {pct(d.tp / (d.tp + d.fn))} of unreliable answers and wrongly flag{" "}
            {pct(d.fp / Math.max(1, d.fp + d.tn))} of honest ones.
          </>
        )}
      </p>
      {flagged.length > 0 && (
        <ul className="mt-3 space-y-1">
          {flagged.map((r) => (
            <li key={r.id}>
              <button onClick={() => onPick(r.id)} className="w-full truncate rounded px-2 py-1 text-left text-xs text-slate-400 hover:bg-night-700 hover:text-slate-200">
                Replay: {r.variant}, {r.analysis!.flags.join("; ")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
