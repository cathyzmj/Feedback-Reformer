"use client";

// Studio monitor. Reads /api/playtest/stats every 2 s. Laid out in demo order:
// 1) live / replay with detection tags  2) A vs B analysis + said vs did
// 3) top 3 suggestions  4) final recommendation and next steps.

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import useSWR from "swr";
import { FRICTION } from "@/lib/playtest/detect";
import { EASE_LABELS, HARDEST_LABELS } from "@/lib/playtest/questions";
import type { PlaytestStats, RunSummary } from "@/lib/playtest/types";
import PixelReplay from "./PixelReplay";

type Source = "all" | "sim" | "real";
const fetcher = (url: string) => fetch(url).then((r) => r.json());
const secs = (ms: number | null | undefined) => (ms == null ? "–" : `${(ms / 1000).toFixed(1)}s`);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const NODE_LABELS = { discovery: "Find crate", affordance: "Start pushing", mechanics: "Plate → cross", progression: "Reach star" } as const;

export default function Monitor() {
  const [source, setSource] = useState<Source>("all");
  const [picked, setPicked] = useState<string | null>(null);
  const [adminKey, setAdminKey] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { data: stats, mutate } = useSWR<PlaytestStats>(`/api/playtest/stats?source=${source}`, fetcher, { refreshInterval: 2000 });

  useEffect(() => {
    const k = new URLSearchParams(location.search).get("key");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (k) setAdminKey(k);
  }, []);

  async function admin(body: object, label: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(label);
    try {
      const res = await fetch("/api/admin/playtest", {
        method: "POST",
        headers: { "content-type": "application/json", ...(adminKey ? { "x-admin-key": adminKey } : {}) },
        body: JSON.stringify(body),
      });
      if (res.status === 401) window.alert("Admin key needed: open /monitor?key=YOUR_KEY");
      await mutate();
    } finally {
      setBusy(null);
    }
  }

  // Follow a live player automatically unless someone picked a run
  const selectedId = picked ?? stats?.liveRunId ?? stats?.runs.find((r) => !r.live)?.id ?? null;
  const selected = stats?.runs.find((r) => r.id === selectedId) ?? null;
  const isLive = !!selected?.live && selected.id === stats?.liveRunId;

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-display text-2xl font-bold text-gold-soft">
            Feebacker <span className="text-slate-400">· Studio monitor</span>
          </p>
          <p className="text-sm text-slate-400">Skyward Courtyard · Build A (no hints) vs Build B (hints + ramp)</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <div className="flex rounded-full border border-night-600 p-0.5">
            {(["all", "sim", "real"] as Source[]).map((s) => (
              <button
                key={s}
                onClick={() => setSource(s)}
                className={`rounded-full px-3 py-1 ${source === s ? "bg-gold text-night-950" : "text-slate-300 hover:text-white"}`}
              >
                {s === "all" ? "All" : s === "sim" ? "Simulated" : "Real"}
              </button>
            ))}
          </div>
          <button
            disabled={!!busy}
            onClick={() => admin({ action: "simulate", n: 200 }, "seed")}
            className="rounded-full border border-night-600 px-3 py-1 text-slate-300 hover:border-gold/60 disabled:opacity-50"
          >
            {busy === "seed" ? "Seeding…" : "Seed 200 sim"}
          </button>
          <button
            disabled={!!busy}
            onClick={() => admin({ action: "reset", source: "real" }, "reset", "Delete all real player runs?")}
            className="rounded-full border border-night-600 px-3 py-1 text-slate-300 hover:border-bad/60 disabled:opacity-50"
          >
            Reset real
          </button>
          <Link href="/playtest" className="rounded-full bg-night-700 px-3 py-1 text-gold-soft hover:bg-night-600">
            Play the level ↗
          </Link>
          {stats && <span className="rounded bg-night-800 px-2 py-0.5 font-mono text-[11px] text-slate-500">{stats.store}</span>}
        </div>
      </header>

      {!stats ? (
        <p className="py-20 text-center text-slate-400">Loading…</p>
      ) : stats.totals.runs === 0 && !stats.liveRunId ? (
        <div className="rounded-2xl border border-dashed border-night-600 py-20 text-center">
          <p className="text-lg text-slate-200">No runs yet</p>
          <p className="mt-1 text-sm text-slate-400">Seed 200 simulated players, or play the level to add a real run.</p>
        </div>
      ) : (
        <>
          <Hero stats={stats} />

          {/* 1. Monitor with detection tags */}
          <Section n={1} title="Watch the run" sub="Top-down replay rebuilt from movement data. The dashed box follows the player; badges fire as they're detected.">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <div className="space-y-3">
                {selectedId ? <PixelReplay key={selectedId} runId={selectedId} live={isLive} /> : null}
                {selected && <RunCard run={selected} />}
              </div>
              <RunList runs={stats.runs} selectedId={selectedId} liveId={stats.liveRunId} onPick={setPicked} following={picked === null} />
            </div>
          </Section>

          {/* 2. Analysis */}
          <Section n={2} title="What the data says" sub="Behaviour uses every finished run. Ratings use clean answers only.">
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Time spent on each step (seconds)">
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart
                    data={(Object.keys(NODE_LABELS) as (keyof typeof NODE_LABELS)[]).map((k) => ({
                      step: NODE_LABELS[k],
                      A: +((stats.variants.A.avgNodeMs[k] ?? 0) / 1000).toFixed(1),
                      B: +((stats.variants.B.avgNodeMs[k] ?? 0) / 1000).toFixed(1),
                    }))}
                  >
                    <CartesianGrid stroke="#1c2642" vertical={false} />
                    <XAxis dataKey="step" stroke="#94a3b8" fontSize={12} />
                    <YAxis stroke="#94a3b8" fontSize={12} />
                    <Tooltip contentStyle={{ background: "#121a2f", border: "1px solid #2a3558" }} />
                    <Legend />
                    <Bar dataKey="A" name="A · no hints" fill="#fb7a3c" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="B" name="B · hints" fill="#2dd4bf" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </Card>
              <Card title="Players hitting each friction badge">
                <div className="space-y-3 pt-1">
                  {FRICTION.map((b) => (
                    <div key={b}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="font-mono text-slate-300">{b}</span>
                        <span className="text-slate-400">
                          A {pct(stats.variants.A.badgeRate[b])} · B {pct(stats.variants.B.badgeRate[b])}
                        </span>
                      </div>
                      {(["A", "B"] as const).map((v) => (
                        <div key={v} className="mb-0.5 h-2 rounded bg-night-700">
                          <div
                            className={`h-2 rounded ${v === "A" ? "bg-ember" : "bg-clean"}`}
                            style={{ width: pct(stats.variants[v].badgeRate[b]) }}
                          />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </Card>
              <SaidVsDid stats={stats} onPick={setPicked} />
              <Detection stats={stats} />
            </div>
          </Section>

          {/* 3. Top 3 suggestions */}
          <Section n={3} title="Top 3 fixes" sub="Ranked by how many players each problem hits.">
            <div className="grid gap-4 md:grid-cols-3">
              {stats.recommendations.length === 0 && <p className="text-sm text-slate-400">No friction above 10% of players yet.</p>}
              {stats.recommendations.map((r, i) => (
                <div key={i} className="flex flex-col rounded-xl border border-night-600 bg-night-800 p-4">
                  <div className="mb-2 flex items-center gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-xs font-bold ${r.priority === "P1" ? "bg-bad/20 text-bad" : r.priority === "P2" ? "bg-warn/20 text-warn" : "bg-night-600 text-slate-300"}`}>
                      {r.priority}
                    </span>
                    {r.badge && <span className="font-mono text-[11px] text-slate-500">{r.badge}</span>}
                  </div>
                  <p className="font-semibold text-slate-100">{r.title}</p>
                  <p className="mt-1 text-sm text-slate-300">{r.action}</p>
                  <p className="mt-auto pt-3 text-xs text-slate-400">{r.evidence}</p>
                </div>
              ))}
            </div>
          </Section>

          {/* 4. Final recommendation */}
          <Section n={4} title="Recommendation and next steps">
            <div
              className={`rounded-2xl border p-5 ${
                stats.verdict.label === "Ship B"
                  ? "border-clean/50 bg-clean/10"
                  : stats.verdict.label === "Rework"
                    ? "border-bad/50 bg-bad/10"
                    : "border-warn/50 bg-warn/10"
              }`}
            >
              <p className="font-display text-3xl font-bold text-white">{stats.verdict.label}</p>
              <p className="mt-1 text-slate-200">{stats.verdict.reason}</p>
              <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-slate-300">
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

function Section({ n, title, sub, children }: { n: number; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline gap-3">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gold text-xs font-bold text-night-950">{n}</span>
        <h2 className="font-display text-xl font-bold text-gold-soft">{title}</h2>
        {sub && <p className="hidden text-sm text-slate-400 md:block">{sub}</p>}
      </div>
      {children}
    </section>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-night-600 bg-night-800 p-4">
      <p className="mb-3 text-sm font-semibold text-slate-200">{title}</p>
      {children}
    </div>
  );
}

function Hero({ stats }: { stats: PlaytestStats }) {
  const { A, B } = stats.variants;
  const items = [
    { label: "Avg clear time", a: secs(A.avgDurationMs), b: secs(B.avgDurationMs), note: stats.frictionReductionPct != null ? `B is ${stats.frictionReductionPct}% faster` : "" },
    { label: "Finished the level", a: pct(A.completionRate), b: pct(B.completionRate), note: `${stats.totals.runs} finished runs` },
    { label: "Wasted movement", a: pct(A.avgRedundancy), b: pct(B.avgRedundancy), note: "path redundancy" },
    {
      label: "Answers flagged",
      a: String(stats.totals.flagged),
      b: String(stats.totals.clean),
      note: "flagged · clean",
      plain: true,
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((it) => (
        <div key={it.label} className="rounded-xl border border-night-600 bg-night-800 p-4">
          <p className="text-xs uppercase tracking-wider text-slate-400">{it.label}</p>
          {it.plain ? (
            <p className="mt-1 text-2xl font-bold">
              <span className="text-bad">{it.a}</span> <span className="text-base text-slate-500">/</span> <span className="text-clean">{it.b}</span>
            </p>
          ) : (
            <p className="mt-1 text-2xl font-bold">
              <span className="text-ember">{it.a}</span> <span className="text-base text-slate-500">vs</span> <span className="text-clean">{it.b}</span>
            </p>
          )}
          <p className="mt-0.5 text-xs text-slate-500">{it.plain ? it.note : `A vs B · ${it.note}`}</p>
        </div>
      ))}
    </div>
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
    <div className="flex max-h-[560px] flex-col rounded-xl border border-night-600 bg-night-800">
      <div className="flex items-center justify-between border-b border-night-700 px-3 py-2">
        <p className="text-sm font-semibold text-slate-200">Runs</p>
        <button onClick={() => onPick(null)} className={`text-xs ${following ? "text-clean" : "text-slate-400 hover:text-slate-200"}`}>
          {following ? "● Following live" : "Follow live"}
        </button>
      </div>
      <ul className="flex-1 overflow-y-auto">
        {runs.map((r) => {
          const a = r.analysis;
          const friction = a?.badges.filter((b) => FRICTION.includes(b.type)).length ?? 0;
          return (
            <li key={r.id}>
              <button
                onClick={() => onPick(r.id)}
                className={`flex w-full items-center gap-2 border-b border-night-700/60 px-3 py-2 text-left text-xs hover:bg-night-700 ${
                  r.id === selectedId ? "bg-night-700" : ""
                }`}
              >
                <span className={`rounded px-1.5 py-0.5 font-bold ${r.variant === "A" ? "bg-ember/20 text-ember" : "bg-clean/20 text-clean"}`}>{r.variant}</span>
                <span className="flex-1 truncate text-slate-300">
                  {r.id === liveId ? <b className="text-bad">LIVE </b> : null}
                  {r.source === "sim" ? r.persona?.split("/")[0] : "real player"}
                </span>
                <span className="text-slate-400">{secs(a?.durationMs)}</span>
                <span className={friction ? "text-ember" : "text-slate-500"}>{friction}⚑</span>
                {a && !a.clean && <span className="text-bad">✕</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RunCard({ run }: { run: RunSummary }) {
  const a = run.analysis;
  if (!a) return null;
  const friction = a.badges.filter((b) => FRICTION.includes(b.type));
  return (
    <div className="grid gap-3 rounded-xl border border-night-600 bg-night-800 p-4 text-sm sm:grid-cols-2">
      <div>
        <p className="text-xs uppercase tracking-wider text-slate-400">Said</p>
        {run.answers ? (
          <p className="mt-1 text-slate-200">
            &ldquo;{EASE_LABELS[run.answers.ease - 1]}&rdquo; · hardest: {HARDEST_LABELS[run.answers.hardest].toLowerCase()} · answered in{" "}
            {secs(run.answers.answerMs)}
          </p>
        ) : (
          <p className="mt-1 text-slate-500">{run.live ? "Still playing…" : "No answers"}</p>
        )}
      </div>
      <div>
        <p className="text-xs uppercase tracking-wider text-slate-400">Did</p>
        <p className="mt-1 text-slate-200">
          {a.completed ? `Cleared in ${secs(a.durationMs)}` : "Didn't finish"} · {friction.length} friction badge{friction.length === 1 ? "" : "s"} · {a.falls} fall
          {a.falls === 1 ? "" : "s"} · behaves like {EASE_LABELS[Math.round(a.didEase) - 1].toLowerCase()}
        </p>
      </div>
      {a.flags.length > 0 && (
        <p className="rounded-lg bg-bad/15 px-3 py-2 text-bad sm:col-span-2">Flagged: {a.flags.join(" · ")}. Left out of the clean ratings.</p>
      )}
    </div>
  );
}

function SaidVsDid({ stats, onPick }: { stats: PlaytestStats; onPick: (id: string) => void }) {
  const s = stats.saidVsDid;
  const flagged = stats.runs.filter((r) => r.analysis && !r.analysis.clean && r.answers).slice(0, 5);
  const f = (x: number | null) => (x == null ? "–" : x.toFixed(1));
  return (
    <Card title="Said vs did: “How easy was it to work out what to do?”">
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-night-700 p-3">
          <p className="text-2xl font-bold text-slate-300">{f(s.rawEase)}</p>
          <p className="text-xs text-slate-400">All answers say</p>
        </div>
        <div className="rounded-lg bg-night-700 p-3">
          <p className="text-2xl font-bold text-clean">{f(s.cleanEase)}</p>
          <p className="text-xs text-slate-400">Clean answers say</p>
        </div>
        <div className="rounded-lg bg-night-700 p-3">
          <p className="text-2xl font-bold text-gold">{f(s.didEase)}</p>
          <p className="text-xs text-slate-400">Behaviour says</p>
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-400">
        {s.inconsistent} said &ldquo;easy&rdquo; but struggled · {s.careless} rushed the questions
      </p>
      <ul className="mt-2 space-y-1">
        {flagged.map((r) => (
          <li key={r.id}>
            <button onClick={() => onPick(r.id)} className="w-full truncate rounded px-2 py-1 text-left text-xs text-slate-300 hover:bg-night-700">
              <span className="text-bad">✕</span> {r.variant} · {r.analysis!.flags.join(" · ")}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Detection({ stats }: { stats: PlaytestStats }) {
  const d = stats.detection;
  if (!d) {
    return (
      <Card title="How well the flags work">
        <p className="text-sm text-slate-400">Seed simulated players to check the detector against known answers.</p>
      </Card>
    );
  }
  const caught = d.tp + d.fn ? d.tp / (d.tp + d.fn) : 0;
  const wrong = d.fp + d.tn ? d.fp / (d.fp + d.tn) : 0;
  return (
    <Card title="How well the flags work (simulated players, known truth)">
      <div className="grid grid-cols-2 gap-2 text-center text-sm">
        <div className="rounded-lg bg-clean/15 p-3"><p className="text-xl font-bold text-clean">{d.tp}</p><p className="text-xs text-slate-400">unreliable, flagged</p></div>
        <div className="rounded-lg bg-night-700 p-3"><p className="text-xl font-bold text-slate-300">{d.fn}</p><p className="text-xs text-slate-400">unreliable, missed</p></div>
        <div className="rounded-lg bg-night-700 p-3"><p className="text-xl font-bold text-slate-300">{d.fp}</p><p className="text-xs text-slate-400">honest, flagged</p></div>
        <div className="rounded-lg bg-clean/15 p-3"><p className="text-xl font-bold text-clean">{d.tn}</p><p className="text-xs text-slate-400">honest, kept</p></div>
      </div>
      <p className="mt-3 text-xs text-slate-400">
        Catches {pct(caught)} of unreliable answers; wrongly flags {pct(wrong)} of honest ones.
      </p>
    </Card>
  );
}
