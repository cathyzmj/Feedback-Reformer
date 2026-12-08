"use client";

import { AnimatePresence, motion } from "motion/react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import useSWR from "swr";
import { GAME_NAME } from "@/lib/survey";
import type { Analysis, EffortBand, FeedItem, SourceFilter, Stats } from "@/lib/types";

const fetcher = (url: string) => fetch(url).then((r) => r.json());
const pct = (x: number | null | undefined, digits = 0) => (x == null ? "–" : `${(x * 100).toFixed(digits)}%`);

function useTween(target: number | null, ms = 700) {
  const [v, setV] = useState(target ?? 0);
  const from = useRef(target ?? 0);
  useEffect(() => {
    if (target == null) return;
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const val = a + (target - a) * (1 - Math.pow(1 - p, 3));
      from.current = val;
      setV(val);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

export default function Dashboard() {
  const [source, setSource] = useState<SourceFilter>("all");
  const [clean, setClean] = useState(false);
  const [adminKey, setAdminKey] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing from browser-only storage
    setAdminKey(new URLSearchParams(location.search).get("key"));
    setOrigin(process.env.NEXT_PUBLIC_SITE_URL || location.origin);
  }, []);

  const { data: stats, mutate: refreshStats } = useSWR<Stats>(`/api/stats?source=${source}`, fetcher, {
    refreshInterval: 2000,
  });
  const { data: analysisRes, mutate: refreshAnalysis } = useSWR<{ analysis: Analysis | null }>("/api/analyze", fetcher);

  async function admin(label: string, url: string, body?: object) {
    setBusy(label);
    setNotice(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(adminKey ? { "x-admin-key": adminKey } : {}) },
        body: JSON.stringify(body ?? {}),
      });
      const json = await res.json();
      if (!res.ok) setNotice(json.error ?? `Failed (${res.status})`);
      await Promise.all([refreshStats(), refreshAnalysis()]);
    } catch (e) {
      setNotice(String(e));
    } finally {
      setBusy(null);
    }
  }

  const surveyUrl = `${origin}/s?v=B`;

  return (
    <main className="min-h-screen bg-night-950 px-6 py-5 text-slate-200">
      {/* Top bar */}
      <header className="mb-5 flex flex-wrap items-center gap-4">
        <div className="mr-auto">
          <p className="font-display text-2xl font-bold text-gold-soft">Questline <span className="text-slate-400">· Studio</span></p>
          <p className="text-sm text-slate-400">{GAME_NAME} closed beta · live feedback</p>
        </div>
        <Segmented
          value={source}
          onChange={setSource}
          options={[["all", "All data"], ["real", "Real players"], ["sim", "Simulated"]]}
        />
        <div className="flex flex-wrap gap-2 text-sm">
          <AdminButton busy={busy} label="Seed 200 simulated" onClick={() => admin("Seed 200 simulated", "/api/admin/simulate", { n: 200 })} />
          <AdminButton
            busy={busy}
            label="Reset simulated"
            onClick={() => confirm("Delete all simulated responses?") && admin("Reset simulated", "/api/admin/reset", { source: "sim" })}
          />
          <AdminButton
            busy={busy}
            label="Reset real"
            onClick={() => confirm("Delete ALL real player responses? This cannot be undone.") && admin("Reset real", "/api/admin/reset", { source: "real" })}
          />
        </div>
        {stats && (
          <span className={`rounded-full px-2.5 py-1 text-xs ${stats.store === "local" ? "bg-warn/15 text-warn" : "bg-clean/15 text-clean"}`}>
            {stats.store === "local" ? "Local store (dev only)" : "Supabase"}
          </span>
        )}
      </header>
      {notice && <p className="mb-4 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad">{notice}</p>}

      {!stats ? (
        <p className="text-slate-500">Loading…</p>
      ) : (
        <div className="grid grid-cols-12 gap-4">
          {/* Hero row */}
          <HeroCard
            className="col-span-12 md:col-span-3"
            label="Clean responses per tester"
            note="Real players · A/B"
            a={stats.variants.A.started ? stats.variants.A.cleanPerTester : null}
            b={stats.variants.B.started ? stats.variants.B.cleanPerTester : null}
          />
          <HeroCard
            className="col-span-12 md:col-span-3"
            label="Finished the whole survey"
            note="Real players · A/B"
            a={stats.variants.A.started ? stats.variants.A.completedAll / stats.variants.A.started : null}
            b={stats.variants.B.started ? stats.variants.B.completedAll / stats.variants.B.started : null}
          />
          <Card className="col-span-12 md:col-span-3">
            <CardLabel>Flagged as low effort</CardLabel>
            <p className="mt-2 font-display text-5xl font-bold text-bad">
              {stats.quality.answered ? pct(stats.quality.flagged / stats.quality.answered) : "–"}
            </p>
            <p className="mt-1 text-sm text-slate-400">
              {stats.quality.flagged} of {stats.quality.answered} responses · {sourceLabel(source)}
            </p>
          </Card>
          <Card className="col-span-12 flex items-center gap-4 md:col-span-3">
            <div className="rounded-xl bg-white p-2">
              {origin && <QRCodeSVG value={surveyUrl} size={104} />}
            </div>
            <div className="min-w-0">
              <CardLabel>Scan to play</CardLabel>
              <p className="mt-1 break-all text-xs text-slate-400">{surveyUrl}</p>
              <p className="mt-2 text-xs text-slate-500">{stats.totals.real} real · {stats.totals.sim} simulated</p>
            </div>
          </Card>

          {/* Money shot */}
          <MoneyShot stats={stats} clean={clean} setClean={setClean} />

          {/* Live feed */}
          <Card className="col-span-12 row-span-2 md:col-span-4">
            <div className="flex items-center justify-between">
              <CardLabel>Live responses</CardLabel>
              <span className="flex items-center gap-1.5 text-xs text-clean">
                <span className="h-2 w-2 animate-pulse rounded-full bg-clean" /> live
              </span>
            </div>
            <ul className="mt-3 flex max-h-[560px] flex-col gap-2 overflow-hidden">
              <AnimatePresence initial={false}>
                {stats.feed.map((f) => <FeedRow key={f.id + f.at} item={f} />)}
              </AnimatePresence>
              {stats.feed.length === 0 && <li className="text-sm text-slate-500">No responses yet. Scan the QR code.</li>}
            </ul>
          </Card>

          {/* Funnel */}
          <Card className="col-span-12 md:col-span-4">
            <CardLabel>Players reaching each module</CardLabel>
            <p className="text-xs text-slate-500">Real players. B rotates module order.</p>
            <div className="mt-3 h-48">
              {stats.totals.real === 0 ? (
                <p className="pt-16 text-center text-sm text-slate-500">Waiting for real testers…</p>
              ) : (
                <ResponsiveContainer>
                  <BarChart data={stats.funnel}>
                    <CartesianGrid stroke="#1c2642" vertical={false} />
                    <XAxis dataKey="label" stroke="#64748b" fontSize={12} />
                    <YAxis stroke="#64748b" fontSize={12} allowDecimals={false} />
                    <Tooltip contentStyle={{ background: "#121a2f", border: "1px solid #2a3558", borderRadius: 8 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="A" name="A · classic" fill="#64748b" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="B" name="B · Questline" fill="#f5c451" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </Card>

          {/* Detection accuracy */}
          <Detection stats={stats} />

          {/* AI recommendations */}
          <Recommendations
            analysis={analysisRes?.analysis ?? null}
            busy={busy}
            onGenerate={() => admin("Generate AI analysis", `/api/analyze?source=${source}`)}
          />
        </div>
      )}
    </main>
  );
}

function sourceLabel(s: SourceFilter) {
  return s === "all" ? "all data" : s === "real" ? "real players" : "simulated";
}

function Card({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <section className={`rounded-2xl border border-night-700 bg-night-900 p-5 ${className}`}>{children}</section>;
}

function CardLabel({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">{children}</p>;
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="flex rounded-full border border-night-600 bg-night-900 p-1 text-sm">
      {options.map(([v, label]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={`rounded-full px-3.5 py-1.5 transition ${value === v ? "bg-gold text-night-950" : "text-slate-300 hover:text-white"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function AdminButton({ label, busy, onClick }: { label: string; busy: string | null; onClick: () => void }) {
  return (
    <button
      disabled={!!busy}
      onClick={onClick}
      className="rounded-full border border-night-600 px-3 py-1.5 text-slate-300 hover:border-gold/60 hover:text-white disabled:opacity-40"
    >
      {busy === label ? "Working…" : label}
    </button>
  );
}

function HeroCard({ label, note, a, b, className }: { label: string; note: string; a: number | null; b: number | null; className?: string }) {
  const lift = a && b != null ? (b - a) / a : null;
  return (
    <Card className={className}>
      <CardLabel>{label}</CardLabel>
      <div className="mt-2 flex items-baseline gap-3">
        <p className="font-display text-5xl font-bold text-clean">{pct(b)}</p>
        <p className="text-sm text-slate-400">B</p>
        <p className="ml-2 font-display text-2xl text-slate-400">{pct(a)}</p>
        <p className="text-sm text-slate-500">A</p>
      </div>
      <p className="mt-1 text-sm text-slate-400">
        {lift != null ? <span className={lift >= 0 ? "text-clean" : "text-bad"}>{lift >= 0 ? "+" : ""}{pct(lift)} vs A · </span> : null}
        {note}
      </p>
    </Card>
  );
}

function MoneyShot({ stats, clean, setClean }: { stats: Stats; clean: boolean; setClean: (v: boolean) => void }) {
  const l2 = stats.level2;
  const target = clean ? l2.cleanMean : l2.rawMean;
  const v = useTween(target);
  const fine = target != null && target >= l2.threshold;
  const removed = l2.rawN - l2.cleanN;

  return (
    <Card className="col-span-12 md:col-span-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <CardLabel>Level 2 · Ember Caverns · overall rating</CardLabel>
          <p className="mt-1 text-sm text-slate-400">Out of 5 · {sourceLabel(stats.source)}</p>
        </div>
        <button
          onClick={() => setClean(!clean)}
          className={`flex items-center gap-3 rounded-full border px-4 py-2 text-base font-semibold transition ${
            clean ? "border-clean bg-clean/15 text-clean" : "border-night-600 text-slate-300"
          }`}
          aria-pressed={clean}
        >
          <span className={`relative h-6 w-11 rounded-full transition ${clean ? "bg-clean" : "bg-night-600"}`}>
            <motion.span
              className="absolute top-0.5 h-5 w-5 rounded-full bg-white"
              animate={{ left: clean ? 22 : 2 }}
              transition={{ type: "spring", stiffness: 500, damping: 30 }}
            />
          </span>
          Clean data
        </button>
      </div>

      {target == null ? (
        <p className="py-16 text-center text-slate-500">No Level 2 answers yet. Seed simulated players or scan the QR code.</p>
      ) : (
        <>
          <div className="mt-6 flex items-end gap-6">
            <p className="font-display text-8xl font-bold leading-none text-slate-50">{v.toFixed(2)}</p>
            <AnimatePresence mode="wait">
              <motion.span
                key={fine ? "fine" : "bad"}
                initial={{ opacity: 0, y: 10, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10 }}
                className={`mb-2 rounded-full px-4 py-2 text-lg font-semibold ${
                  fine ? "bg-clean/15 text-clean" : "bg-ember/20 text-ember"
                }`}
              >
                {fine ? "✓ Looks fine" : "⚠ Too hard: fix before launch"}
              </motion.span>
            </AnimatePresence>
          </div>

          <div className="relative mt-6 h-5 rounded-full bg-night-800">
            <motion.div
              className={`h-full rounded-full ${fine ? "bg-clean" : "bg-ember"}`}
              animate={{ width: `${(v / 5) * 100}%` }}
              transition={{ duration: 0.1 }}
            />
            <div className="absolute -top-2 h-9 w-0.5 bg-slate-300" style={{ left: `${(l2.threshold / 5) * 100}%` }} />
            <span className="absolute -top-7 -translate-x-1/2 text-xs text-slate-400" style={{ left: `${(l2.threshold / 5) * 100}%` }}>
              “fine” line {l2.threshold}
            </span>
          </div>

          <p className="mt-5 text-base text-slate-300">
            {clean ? (
              <>
                Removed <b className="text-bad">{removed}</b> low-effort responses.{" "}
                {l2.tooHardShareClean != null && (
                  <>
                    <b className="text-ember">{pct(l2.tooHardShareClean)}</b> of careful players say Level 2 is too hard.
                  </>
                )}
              </>
            ) : (
              <>
                All {l2.rawN} responses, including {removed} speed-clickers. Turn on <b>Clean data</b> to see what careful
                players think.
              </>
            )}
          </p>
        </>
      )}
    </Card>
  );
}

const BAND_STYLE: Record<EffortBand, string> = {
  careful: "bg-clean/15 text-clean border-clean/40",
  check: "bg-warn/15 text-warn border-warn/40",
  low: "bg-bad/15 text-bad border-bad/40",
};

function timeAgo(iso: string) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

function FeedRow({ item }: { item: FeedItem }) {
  return (
    <motion.li
      layout
      initial={{ opacity: 0, x: 40, backgroundColor: "#f5c45133" }}
      animate={{ opacity: 1, x: 0, backgroundColor: "#121a2f" }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.5 }}
      className="flex items-center gap-3 rounded-xl border border-night-700 px-3 py-2.5"
    >
      <span
        className={`flex h-10 w-12 shrink-0 items-center justify-center rounded-lg border text-sm font-bold ${
          item.band ? BAND_STYLE[item.band] : "border-night-600 text-slate-500"
        }`}
      >
        {item.effortScore ?? "…"}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-slate-200">{item.reason}</p>
        <p className="text-xs text-slate-500">
          {item.variant === "B" ? "Questline" : "Classic"} · {item.modulesCompleted}/4 modules
          {item.source === "sim" && " · simulated"} · {timeAgo(item.at)}
        </p>
      </div>
    </motion.li>
  );
}

function Detection({ stats }: { stats: Stats }) {
  const d = stats.detection;
  const careless = d.truePositive + d.falseNegative;
  const careful = d.falsePositive + d.trueNegative;
  const cell = (n: number, good: boolean, label: string) => (
    <div className={`rounded-xl p-3 ${good ? "bg-clean/10" : "bg-bad/10"}`}>
      <p className={`font-display text-3xl font-bold ${good ? "text-clean" : "text-bad"}`}>{n}</p>
      <p className="text-xs text-slate-400">{label}</p>
    </div>
  );
  return (
    <Card className="col-span-12 md:col-span-4">
      <CardLabel>Detector accuracy</CardLabel>
      <p className="text-xs text-slate-500">Simulated players with known labels</p>
      {careless + careful === 0 ? (
        <p className="pt-12 text-center text-sm text-slate-500">Seed simulated players to measure.</p>
      ) : (
        <>
          <p className="mt-3 text-sm text-slate-300">
            Caught <b className="text-clean">{d.truePositive} of {careless}</b> careless ({pct(d.detectionRate)}) ·{" "}
            <b className="text-bad">{d.falsePositive}</b> false alarms in {careful} careful ({pct(d.falsePositiveRate, 1)})
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {cell(d.truePositive, true, "Careless · flagged")}
            {cell(d.falseNegative, false, "Careless · missed")}
            {cell(d.falsePositive, false, "Careful · wrongly flagged")}
            {cell(d.trueNegative, true, "Careful · kept")}
          </div>
        </>
      )}
    </Card>
  );
}

function Recommendations({ analysis, busy, onGenerate }: { analysis: Analysis | null; busy: string | null; onGenerate: () => void }) {
  const PRIORITY: Record<string, string> = {
    P1: "bg-bad/20 text-bad",
    P2: "bg-warn/20 text-warn",
    P3: "bg-night-700 text-slate-300",
  };
  return (
    <Card className="col-span-12">
      <div className="flex flex-wrap items-center gap-3">
        <CardLabel>Recommendations for the {GAME_NAME} team</CardLabel>
        {analysis && (
          <span className="rounded-full bg-night-800 px-2.5 py-1 text-xs text-slate-400">
            {analysis.mode === "ai" ? `AI · ${analysis.model}` : "Offline keyword mode (no API key)"} ·{" "}
            {analysis.aiFlagsApplied} AI flags · {timeAgo(analysis.generatedAt)}
          </span>
        )}
        <button
          disabled={!!busy}
          onClick={onGenerate}
          className="ml-auto rounded-full bg-gold px-4 py-2 text-sm font-semibold text-night-950 disabled:opacity-40"
        >
          {busy === "Generate AI analysis" ? "Analysing…" : "Generate AI analysis"}
        </button>
      </div>
      {!analysis ? (
        <p className="py-8 text-center text-sm text-slate-500">No analysis yet.</p>
      ) : (
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {analysis.recommendations.map((r, i) => (
            <motion.article
              key={r.problem + i}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.08 }}
              className="flex flex-col gap-2 rounded-xl border border-night-700 bg-night-800/60 p-4"
            >
              <div className="flex items-center gap-2">
                <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${PRIORITY[r.priority]}`}>{r.priority}</span>
                <span className="text-xs text-slate-400">{r.playersAffected}</span>
              </div>
              <p className="font-semibold text-slate-100">{r.problem}</p>
              {r.evidence.slice(0, 2).map((q) => (
                <p key={q} className="border-l-2 border-gold/40 pl-2 text-sm italic text-slate-400">“{q}”</p>
              ))}
              <p className="mt-auto text-sm text-clean">→ {r.fix}</p>
            </motion.article>
          ))}
        </div>
      )}
    </Card>
  );
}
