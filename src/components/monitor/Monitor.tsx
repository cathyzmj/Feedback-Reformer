"use client";

// Studio monitor: four screens with a bottom bar, in demo order.
// 1 Live wall → 2 What the data says → 3 Fixes → 4 Recommendation.
// The screen is in the URL hash, so the browser's back button works; ← → also switch.

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import useSWR from "swr";
import { LAST_REAL_RUN_KEY } from "@/lib/playtest/roster";
import type { PlaytestStats, RunSummary } from "@/lib/playtest/types";
import DataView from "./DataView";
import FixesView from "./FixesView";
import { fetcher, pct, secs } from "./labels";
import ReplayDialog from "./ReplayDialog";
import Wall from "./Wall";
import { signed } from "@/lib/playtest/questions";

type Source = "all" | "sim" | "real";
const TABS = [
  ["wall", "Live wall"],
  ["data", "What the data says"],
  ["fixes", "Fixes"],
  ["verdict", "Recommendation"],
] as const;
type Tab = (typeof TABS)[number][0];

const onHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
const readTab = (): Tab => TABS.find(([id]) => location.hash === `#${id}`)?.[0] ?? "wall";
const noSubscribe = () => () => undefined;
const readMyRun = () => {
  try {
    return localStorage.getItem(LAST_REAL_RUN_KEY);
  } catch {
    return null;
  }
};

export default function Monitor() {
  const [source, setSource] = useState<Source>("all");
  const [open, setOpen] = useState<{ id: string; startAt: number } | null>(null);
  const [adminKey, setAdminKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tab = useSyncExternalStore(onHash, readTab, (): Tab => "wall");
  const myId = useSyncExternalStore(noSubscribe, readMyRun, () => null);
  const { data: stats, mutate } = useSWR<PlaytestStats>(`/api/playtest/stats?source=${source}`, fetcher, { refreshInterval: 2000 });
  // Every run without its movement trace: enough for the wall, the counters and picking clips
  const { data: allRuns, mutate: mutateRuns } = useSWR<RunSummary[]>("/api/playtest/runs", fetcher, { refreshInterval: 5000 });
  const runs = (Array.isArray(allRuns) ? allRuns : []).filter((r) => source === "all" || r.source === source);
  const liveId = stats?.liveRunId ?? null;
  const openRun = (id: string, startAt = 0) => setOpen({ id, startAt });

  useEffect(() => {
    const k = new URLSearchParams(location.search).get("key");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (k) setAdminKey(k);
    const arrows = (e: KeyboardEvent) => {
      if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || (e.target as HTMLElement).closest("input, dialog")) return;
      const i = TABS.findIndex(([id]) => id === readTab());
      const next = TABS[i + (e.key === "ArrowRight" ? 1 : -1)];
      if (next) location.hash = next[0];
    };
    const closeReplay = () => setOpen(null); // browser back leaves the recording too
    window.addEventListener("keydown", arrows);
    window.addEventListener("hashchange", closeReplay);
    return () => {
      window.removeEventListener("keydown", arrows);
      window.removeEventListener("hashchange", closeReplay);
    };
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
      await Promise.all([mutate(), mutateRuns()]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex h-dvh flex-col bg-page">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <div className="flex items-baseline gap-3">
          <h1 className="font-wordmark text-[28px] uppercase leading-none tracking-[-0.01em] text-gold-ink">Breadcrumb</h1>
          <p className="hidden text-sm text-slate-600 md:block">Studio monitor</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <div className="flex rounded-full border border-line p-0.5" role="group" aria-label="Which runs to include">
            {(["all", "sim", "real"] as Source[]).map((s) => (
              <button key={s} onClick={() => setSource(s)} aria-pressed={source === s} className={`rounded-full px-3 py-0.5 ${source === s ? "bg-line text-gold-ink" : "text-slate-600 hover:text-slate-900"}`}>
                {s === "all" ? "All" : s === "sim" ? "Simulated" : "Real"}
              </button>
            ))}
          </div>
          <details className="relative">
            <summary className="cursor-pointer list-none rounded-full px-3 py-0.5 text-slate-600 hover:text-slate-900">Data</summary>
            <div className="absolute right-0 z-10 mt-2 w-56 space-y-1 rounded-xl border border-line bg-surface p-2 shadow-[0_8px_24px_rgba(15,23,42,0.12)]">
              <button disabled={busy} onClick={() => admin({ action: "simulate", n: 200 })} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-muted disabled:opacity-50">
                Seed 200 simulated players
              </button>
              <button disabled={busy} onClick={() => admin({ action: "reset", source: "real" }, "Delete all real player runs?")} className="block w-full rounded-lg px-3 py-2 text-left text-bad hover:bg-muted disabled:opacity-50">
                Delete real runs
              </button>
              {stats && <p className="px-3 pt-1 text-xs text-slate-500">Stored in {stats.store === "local" ? "a local file" : "Supabase"}</p>}
            </div>
          </details>
          <Link href="/" className="rounded-full border border-line bg-surface px-4 py-1 font-semibold hover:border-gold">
            ← Player side
          </Link>
        </div>
      </header>

      <div className={`min-h-0 flex-1 px-4 pb-3 sm:px-6 ${tab === "wall" ? "" : "overflow-y-auto"}`}>
        {!stats || !allRuns ? (
          <p className="py-20 text-center text-slate-600">Loading players…</p>
        ) : runs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line py-20 text-center">
            <p className="text-lg text-slate-800">No {source === "real" ? "real " : ""}runs yet</p>
            <p className="mt-1 text-sm text-slate-600">Play the level from the player side, or switch to Simulated.</p>
          </div>
        ) : tab === "wall" ? (
          <Wall key={source} runs={runs} liveId={liveId} myId={myId} onOpen={openRun} />
        ) : (
          <div className="mx-auto max-w-6xl py-4">
            {tab === "data" && <DataView stats={stats} onOpen={openRun} />}
            {tab === "fixes" && <FixesView stats={stats} runs={runs} onOpen={openRun} />}
            {tab === "verdict" && <Verdict stats={stats} />}
          </div>
        )}
      </div>

      <nav className="grid shrink-0 grid-cols-4 border-t border-line bg-surface" aria-label="Monitor screens">
        {TABS.map(([id, label], i) => (
          <a
            key={id}
            href={`#${id}`}
            aria-current={tab === id ? "page" : undefined}
            className={`min-w-0 break-words border-t-4 px-1 py-2.5 text-center text-[11px] font-semibold sm:px-2 sm:text-sm ${tab === id ? "border-gold bg-gold-soft/40 text-ink" : "border-transparent text-slate-500 hover:text-slate-900"}`}
          >
            <span className="mr-1.5 tabular-nums">{i + 1}</span>
            {label}
          </a>
        ))}
      </nav>

      {open && (
        <ReplayDialog
          key={`${open.id}-${open.startAt}`}
          id={open.id}
          startAt={open.startAt}
          live={open.id === liveId}
          run={runs.find((r) => r.id === open.id) ?? null}
          onClose={() => setOpen(null)}
        />
      )}
    </main>
  );
}

/** Screen 4: ship, tweak or rework, and what to do next. */
/** Screen 4: the call, the numbers behind it, and what to do next. Set in the wordmark face. */
function Verdict({ stats }: { stats: PlaytestStats }) {
  const { A, B } = stats.variants;
  const v = stats.verdict;
  const tone = v.label === "Ship B" ? "text-gold-ink" : v.label === "Rework" ? "text-bad" : "text-warn";
  const score = (n: number | null) => (n === null ? "–" : signed(n, 1));
  const rows = [
    ["Typical clear time", secs(A.avgDurationMs), secs(B.avgDurationMs)],
    ["Finished the level", pct(A.completionRate), pct(B.completionRate)],
    ["Enjoyment, −5 to +5", score(stats.ratings.A.enjoy), score(stats.ratings.B.enjoy)],
    ["Wasted movement", pct(A.avgRedundancy), pct(B.avgRedundancy)],
  ];
  return (
    <div className="mx-auto grid min-h-full max-w-6xl content-center gap-x-16 gap-y-10 py-6 lg:grid-cols-2">
      <section>
        <p className="text-sm font-semibold text-slate-600">Final recommendation</p>
        <h2 className={`mt-2 font-wordmark text-6xl uppercase leading-none tracking-[-0.01em] sm:text-7xl ${tone}`}>{v.label}</h2>
        <p className="mt-4 text-xl text-balance text-slate-800">{v.reason}</p>

        <table className="mt-8 w-full tabular-nums">
          <thead>
            <tr className="border-b-2 border-ink text-sm">
              <td />
              <th scope="col" className="pb-2 text-right font-semibold text-ember">A · no hints</th>
              <th scope="col" className="pb-2 text-right font-semibold text-clean">B · hints</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, a, b]) => (
              <tr key={label} className="border-b border-line">
                <th scope="row" className="py-3 text-left font-normal text-slate-700">{label}</th>
                <td className="py-3 text-right text-xl text-slate-600">{a}</td>
                <td className="py-3 text-right text-2xl font-bold">{b}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-sm text-slate-600">
          From {stats.totals.runs} finished runs ({stats.source === "all" ? "simulated and real" : stats.source === "sim" ? "simulated" : "real"} players).{" "}
          {stats.totals.flagged} unreliable answers are left out of the ratings.
        </p>
      </section>

      <section>
        <h3 className="font-wordmark text-2xl uppercase tracking-[-0.01em] text-gold-ink">Next steps</h3>
        <ol className="mt-4 space-y-3">
          {v.nextSteps.map((step, i) => (
            <li key={step} className="flex items-start gap-4 rounded-2xl border border-line bg-surface p-4">
              <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold font-wordmark text-lg text-ink">
                {i + 1}
              </span>
              <p className={`self-center text-slate-800 ${i === 0 ? "text-lg font-semibold" : ""}`}>{step}</p>
            </li>
          ))}
        </ol>
        <a href="#fixes" className="mt-4 inline-block text-sm font-semibold text-gold-ink underline underline-offset-4 hover:text-ink">
          See the evidence for each fix
        </a>
      </section>
    </div>
  );
}
