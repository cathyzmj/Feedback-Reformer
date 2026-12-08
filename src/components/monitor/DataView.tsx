"use client";

// Screen 2: what the data says. A vs B headline numbers, where the time goes,
// which problems hit how many players, and what players said vs what they did.

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FRICTION } from "@/lib/playtest/detect";
import type { PlaytestStats } from "@/lib/playtest/types";
import { BADGE_LABELS, pct, secs } from "./labels";

const NODE_LABELS = { discovery: "Find crate", affordance: "Start pushing", mechanics: "Plate → cross", progression: "Reach star" } as const;

export default function DataView({ stats, onOpen }: { stats: PlaytestStats; onOpen: (id: string) => void }) {
  const steps = (Object.keys(NODE_LABELS) as (keyof typeof NODE_LABELS)[]).map((k) => ({
    name: NODE_LABELS[k],
    A: +((stats.variants.A.avgNodeMs[k] ?? 0) / 1000).toFixed(1),
    B: +((stats.variants.B.avgNodeMs[k] ?? 0) / 1000).toFixed(1),
  }));
  const problems = FRICTION.map((b) => ({
    name: BADGE_LABELS[b],
    A: Math.round(stats.variants.A.badgeRate[b] * 100),
    B: Math.round(stats.variants.B.badgeRate[b] * 100),
  }));
  return (
    <div className="space-y-8">
      <ABLine stats={stats} />
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <Compare title="Seconds spent on each step" data={steps} />
        <Compare title="Share of players who hit each problem (%)" data={problems} />
      </div>
      <SaidVsDid stats={stats} onPick={onOpen} />
    </div>
  );
}

function Compare({ title, data }: { title: string; data: { name: string; A: number; B: number }[] }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-3 text-sm font-semibold text-slate-800">{title}</h3>
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={data}>
          <CartesianGrid stroke="#e5e1d8" vertical={false} />
          <XAxis dataKey="name" stroke="#64748b" fontSize={11} tickLine={false} interval={0} />
          <YAxis stroke="#64748b" fontSize={12} tickLine={false} axisLine={false} width={28} />
          <Tooltip cursor={{ fill: "#efece5" }} contentStyle={{ background: "#ffffff", border: "1px solid #d6d1c4" }} />
          <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="A" name="A · no hints" fill="#ea580c" radius={[3, 3, 0, 0]} />
          <Bar dataKey="B" name="B · hints" fill="#0d9488" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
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
          <dt className="text-sm text-slate-600">{label}</dt>
          <dd className="text-2xl font-bold tabular-nums">
            <span className="text-ember">{a}</span>
            <span className="mx-2 text-base font-normal text-slate-500">→</span>
            <span className="text-clean">{b}</span>
          </dd>
        </div>
      ))}
      <p className="self-end pb-1 text-sm text-slate-600">
        A → B, across {stats.totals.runs} finished runs
      </p>
    </dl>
  );
}

function SaidVsDid({ stats, onPick }: { stats: PlaytestStats; onPick: (id: string) => void }) {
  const s = stats.saidVsDid;
  const d = stats.detection;
  const flagged = stats.runs.filter((r) => r.analysis && r.answers && !r.analysis.clean).slice(0, 3);
  const f = (x: number | null) => (x == null ? "–" : x.toFixed(1));
  return (
    <div className="min-w-0">
      <p className="mb-3 text-sm text-slate-700">&ldquo;How easy was it to work out what to do?&rdquo; (out of 5)</p>
      <dl className="grid grid-cols-3 gap-4">
        <div>
          <dd className="text-3xl font-bold tabular-nums text-slate-700">{f(s.rawEase)}</dd>
          <dt className="text-sm text-slate-600">All answers</dt>
        </div>
        <div>
          <dd className="text-3xl font-bold tabular-nums text-clean">{f(s.cleanEase)}</dd>
          <dt className="text-sm text-slate-600">Clean answers</dt>
        </div>
        <div>
          <dd className="text-3xl font-bold tabular-nums text-gold-ink">{f(s.didEase)}</dd>
          <dt className="text-sm text-slate-600">Behaviour</dt>
        </div>
      </dl>
      <p className="mt-4 text-sm text-slate-700">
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
              <button onClick={() => onPick(r.id)} className="w-full truncate rounded px-2 py-1 text-left text-xs text-slate-600 hover:bg-muted hover:text-slate-800">
                Replay: {r.variant}, {r.analysis!.flags.join("; ")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
