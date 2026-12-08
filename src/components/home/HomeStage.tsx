"use client";

// Player side. Two games start together and stop after 15 s:
//   left  = a real player on build B (hints), playing with the keyboard
//   right = one of the 200 simulated players on build A (no hints), replayed in 3D
// Feedbacker's tags pop up on both as they're detected. Then the real player answers 3 questions.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FRICTION } from "@/lib/playtest/detect";
import { EASE_LABELS, HARDEST_LABELS, QUESTIONS, REPLAY_LABELS } from "@/lib/playtest/questions";
import { HOME_PLAY_MS, LAST_REAL_RUN_KEY, pickFeatured } from "@/lib/playtest/roster";
import type { AssignRunResponse, Badge, HardestPart, PlayRun, RunAnalysis, RunSummary, SaveRunRequest, StatedAnswers } from "@/lib/playtest/types";
import { createGame, type GameHandle } from "../playtest/engine";
import TouchPad from "../playtest/TouchPad";

type Phase = "loading" | "ready" | "playing" | "questions" | "sending" | "done";
const DEPLOYED = "https://feedbacker-gules.vercel.app";
const LIVE_POST_MS = 2000;

// Where the QR code sends people: the public site, even when the demo runs on localhost.
const subscribe = () => () => undefined;
const playUrl = () => {
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  return `${process.env.NEXT_PUBLIC_SITE_URL || (local ? DEPLOYED : location.origin)}/playtest`;
};

export default function HomeStage() {
  const realCanvas = useRef<HTMLCanvasElement>(null);
  const simCanvas = useRef<HTMLCanvasElement>(null);
  const real = useRef<GameHandle | null>(null);
  const sim = useRef<GameHandle | null>(null);
  const timer = useRef<number | null>(null);
  const realDone = useRef(false);
  const qStart = useRef(0);

  const [phase, setPhase] = useState<Phase>("loading");
  const [assigned, setAssigned] = useState<AssignRunResponse | null>(null);
  const [simRun, setSimRun] = useState<PlayRun | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [realBadges, setRealBadges] = useState<Badge[]>([]);
  const [realResult, setRealResult] = useState<RunAnalysis | null>(null);
  const [ease, setEase] = useState<number | null>(null);
  const [hardest, setHardest] = useState<HardestPart | null>(null);
  const [replay, setReplay] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const qr = useSyncExternalStore(subscribe, playUrl, () => "");

  const router = useRouter();

  // Get a B slot for the real player and load the simulated A player
  useEffect(() => {
    // Two games side by side don't fit a phone: send phones to the one-game page
    if (window.matchMedia("(pointer: coarse) and (max-width: 767px), (pointer: coarse) and (max-height: 500px)").matches) {
      router.replace("/playtest");
      return;
    }
    let off = false;
    (async () => {
      try {
        const [a, list] = await Promise.all([
          fetch("/api/playtest/assign", { method: "POST", body: JSON.stringify({ v: "B" }) }).then((r) => r.json() as Promise<AssignRunResponse>),
          fetch("/api/playtest/runs").then((r) => r.json() as Promise<RunSummary[]>),
        ]);
        const pick = pickFeatured(list, "A");
        const [full] = pick ? ((await fetch(`/api/playtest/runs?ids=${pick.id}`).then((r) => r.json())) as PlayRun[]) : [];
        if (off) return;
        setAssigned(a);
        setSimRun(full ?? null);
        setPhase("ready");
      } catch {
        if (!off) setError("Couldn't reach the server. Refresh to try again.");
      }
    })();
    return () => {
      off = true;
      if (timer.current) window.clearInterval(timer.current);
      real.current?.dispose();
      sim.current?.dispose();
    };
  }, [router]);

  function payload(live: boolean, answers: StatedAnswers | null): SaveRunRequest {
    const g = real.current!;
    return { id: assigned!.runId, variant: "B", live, samples: g.samples(), events: g.events(), answers };
  }
  const post = async (body: SaveRunRequest) => {
    const res = await fetch("/api/playtest/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const out = (await res.json()) as { analysis: RunAnalysis };
    setRealBadges(out.analysis.badges);
    return out.analysis;
  };

  function stopReal() {
    if (realDone.current) return;
    realDone.current = true;
    real.current?.quit("timeout"); // no-op if the star was already collected
    post(payload(true, null)).catch(() => undefined);
    qStart.current = performance.now();
    setPhase("questions");
  }

  function start() {
    if (!realCanvas.current || !simCanvas.current || !assigned) return;
    try {
      localStorage.setItem(LAST_REAL_RUN_KEY, assigned.runId);
    } catch {
      /* private mode: the monitor just won't pin your run */
    }
    real.current = createGame(realCanvas.current, { variant: "B", onFinish: stopReal });
    if (simRun) sim.current = createGame(simCanvas.current, { variant: "A", replay: { samples: simRun.samples, events: simRun.events } });
    realCanvas.current.focus();
    let ticks = 0;
    timer.current = window.setInterval(() => {
      const t = Math.min(HOME_PLAY_MS, real.current?.elapsedMs() ?? 0);
      setElapsed(t);
      if (!realDone.current && ++ticks % (LIVE_POST_MS / 250) === 0) post(payload(true, null)).catch(() => undefined);
      if (t >= HOME_PLAY_MS) {
        window.clearInterval(timer.current!);
        timer.current = null;
        sim.current?.quit();
        stopReal();
      }
    }, 250);
    setPhase("playing");
  }

  async function submit() {
    if (ease === null || hardest === null || replay === null) return;
    const answers: StatedAnswers = { ease, hardest, replay, answerMs: Math.round(performance.now() - qStart.current) };
    setPhase("sending");
    try {
      setRealResult(await post(payload(false, answers)));
      setPhase("done");
    } catch {
      setError("Couldn't save your answers. Try again.");
      setPhase("questions");
    }
  }

  const left = Math.max(0, HOME_PLAY_MS - elapsed);
  const started = phase === "playing" || phase === "questions" || phase === "sending" || phase === "done";
  const simBadges = started ? (simRun?.analysis?.badges ?? []).filter((b) => b.t0 <= elapsed && b.t0 < HOME_PLAY_MS) : [];
  const timeUp = started && elapsed >= HOME_PLAY_MS;

  return (
    <main className="flex h-dvh min-h-[560px] flex-col gap-3 overflow-hidden bg-page px-4 pb-3 pt-3 sm:px-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <h1 className="font-display text-2xl font-bold text-gold-ink">Feedbacker</h1>
          <span className="hidden text-sm text-slate-600 sm:inline">Player side · Skyward Courtyard playtest</span>
        </div>
        <Link href="/monitor" className="rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-semibold text-slate-800 hover:border-gold">
          Studio monitor →
        </Link>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-2">
        <Pane
          tag="B"
          title="Real player"
          sub="Group B · hints"
          canvasRef={realCanvas}
          badges={realBadges.filter((b) => b.t0 <= elapsed)}
          elapsed={started ? Math.min(elapsed, realResult?.durationMs ?? elapsed) : null}
          interactive
        >
          {phase === "playing" && <TouchPad game={() => real.current} />}
          {phase === "ready" && (
            <Veil>
              <p className="text-sm text-slate-700">You play build B. Find a way to reach the star.</p>
              <p className="mt-2 text-xs text-slate-500">WASD / arrows move · Space jump · Q E or drag to look</p>
            </Veil>
          )}
          {(phase === "questions" || phase === "sending") && (
            <Veil wide>
              <div className="space-y-3 text-left">
                <p className="text-xs uppercase tracking-[0.25em] text-gold-ink">{timeUp ? "Time's up · " : ""}3 quick questions</p>
                <Choice prompt={QUESTIONS[0].prompt} options={EASE_LABELS.map((l, i) => [i + 1, l])} value={ease} onChange={setEase} />
                <Choice
                  prompt={QUESTIONS[1].prompt}
                  options={(Object.keys(HARDEST_LABELS) as HardestPart[]).map((k) => [k, HARDEST_LABELS[k]])}
                  value={hardest}
                  onChange={setHardest}
                  column
                />
                <Choice prompt={QUESTIONS[2].prompt} options={REPLAY_LABELS.map((l, i) => [i + 1, l])} value={replay} onChange={setReplay} />
                <button
                  onClick={submit}
                  disabled={phase === "sending" || ease === null || hardest === null || replay === null}
                  className="w-full rounded-full bg-gold py-2.5 font-semibold text-ink hover:bg-gold-soft disabled:opacity-50"
                >
                  {phase === "sending" ? "Sending…" : ease === null || hardest === null || replay === null ? "Answer all 3 to finish" : "Finish"}
                </button>
              </div>
            </Veil>
          )}
          {phase === "done" && realResult && (
            <Veil>
              <p className="font-display text-xl font-bold">Thanks for playing</p>
              <p className="mt-1 text-sm text-slate-700">
                {realResult.completed ? `Star reached in ${(realResult.durationMs / 1000).toFixed(1)}s` : "Run saved"} ·{" "}
                {realResult.badges.filter((b) => FRICTION.includes(b.type)).length} stuck moment(s) tagged
                {realResult.flags.length ? ` · answers flagged: ${realResult.flags.join("; ")}` : ""}
              </p>
            </Veil>
          )}
        </Pane>

        <Pane tag="A" title="Simulated player" sub="Group A · no hints" canvasRef={simCanvas} badges={simBadges} elapsed={started ? elapsed : null}>
          {phase === "ready" && (
            <Veil>
              <p className="text-sm text-slate-700">One of 200 simulated players, on build A.</p>
              <p className="mt-2 text-xs text-slate-500">Replayed from its recorded run, side by side with you.</p>
            </Veil>
          )}
          {phase === "loading" && <Veil><p className="text-sm text-slate-600">Loading the simulated player…</p></Veil>}
        </Pane>
      </div>

      <footer className="grid shrink-0 grid-cols-[1fr_auto] items-center gap-4 sm:grid-cols-[1fr_auto_1fr]">
        <p className="hidden text-sm text-slate-600 sm:block">
          Both games stop after 15 seconds. Feedbacker tags friction as it happens, then checks what the player says against what they did.
        </p>
        <div className="flex flex-col items-center gap-1">
          {error ? (
            <p className="rounded-lg bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>
          ) : phase === "ready" || phase === "loading" ? (
            <button
              onClick={start}
              disabled={phase !== "ready"}
              className="glow-gold rounded-full bg-gold px-10 py-3 text-lg font-bold text-ink hover:bg-gold-soft disabled:opacity-50"
            >
              {phase === "loading" ? "Getting ready…" : "Start both games"}
            </button>
          ) : phase === "done" ? (
            <div className="flex gap-2">
              <Link href="/monitor" className="glow-gold rounded-full bg-gold px-8 py-3 text-lg font-bold text-ink hover:bg-gold-soft">
                Open the studio monitor →
              </Link>
              <button onClick={() => window.location.reload()} className="rounded-full border border-line bg-surface px-5 py-3 font-semibold hover:border-gold">
                Again
              </button>
            </div>
          ) : (
            <>
              <p className={`font-mono text-4xl font-bold tabular-nums ${left <= 3000 ? "text-bad" : "text-ink"}`} aria-live="polite">
                {(left / 1000).toFixed(1)}s
              </p>
              <div className="h-1.5 w-56 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-gold transition-[width] duration-200" style={{ width: `${(elapsed / HOME_PLAY_MS) * 100}%` }} />
              </div>
            </>
          )}
        </div>
        <div className="flex items-center justify-end gap-3">
          <p className="hidden text-right text-xs leading-snug text-slate-600 lg:block">
            Play it yourself
            <br />
            <span className="text-slate-500">scan to join the test</span>
          </p>
          <div className="rounded-xl border border-line bg-white p-1.5 shadow-sm">
            {qr ? <QRCodeSVG value={qr} size={88} marginSize={0} fgColor="#1b2033" aria-label={`QR code to play: ${qr}`} /> : <div className="h-[88px] w-[88px]" />}
          </div>
        </div>
      </footer>
    </main>
  );
}

function Pane({
  tag,
  title,
  sub,
  canvasRef,
  badges,
  elapsed,
  interactive,
  children,
}: {
  tag: "A" | "B";
  title: string;
  sub: string;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  badges: Badge[];
  elapsed: number | null;
  interactive?: boolean;
  children?: React.ReactNode;
}) {
  const recent = badges.slice(-3).reverse();
  return (
    <section className="flex min-h-[240px] min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
        <div className="flex items-center gap-2">
          <span className={`rounded px-1.5 font-mono text-sm font-bold ${tag === "A" ? "bg-ember/15 text-ember" : "bg-clean/15 text-clean"}`}>{tag}</span>
          <p className="font-semibold">{title}</p>
          <p className="text-sm text-slate-500">{sub}</p>
        </div>
        <p className="font-mono text-sm tabular-nums text-slate-600">{elapsed === null ? "" : `${(elapsed / 1000).toFixed(1)}s`}</p>
      </div>
      <div className="relative min-h-0 flex-1 bg-[#cfe2f3]">
        <canvas ref={canvasRef} tabIndex={interactive ? 0 : -1} className="absolute inset-0 h-full w-full outline-none" />
        <ul className="pointer-events-none absolute left-3 top-3 space-y-1.5" aria-live="polite">
          {recent.map((b) => (
            <li
              key={`${b.type}-${b.t0}`}
              className={`w-fit rounded-md px-2 py-1 font-mono text-[11px] font-bold text-white shadow ${FRICTION.includes(b.type) ? "bg-ember" : "bg-clean"}`}
            >
              {b.type} <span className="font-sans font-normal opacity-90">· {b.detail}</span>
            </li>
          ))}
        </ul>
        {children}
      </div>
    </section>
  );
}

function Veil({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center overflow-y-auto bg-[#cfe2f3]/70 p-3 backdrop-blur-sm">
      <div className={`w-full rounded-2xl border border-gold/40 bg-white/95 p-4 text-center shadow-xl ${wide ? "max-w-md" : "max-w-sm"}`}>{children}</div>
    </div>
  );
}

function Choice<T extends string | number>({
  prompt,
  options,
  value,
  onChange,
  column,
}: {
  prompt: string;
  options: [T, string][];
  value: T | null;
  onChange: (v: T) => void;
  column?: boolean;
}) {
  return (
    <fieldset>
      <legend className="mb-2 font-medium">{prompt}</legend>
      <div className={column ? "grid gap-1.5" : "grid grid-cols-5 gap-1.5"}>
        {options.map(([v, label]) => (
          <button
            key={String(v)}
            type="button"
            onClick={() => onChange(v)}
            className={`rounded-lg border px-2 py-2 text-xs transition ${
              value === v ? "border-amber-500 bg-amber-100 font-semibold text-amber-900" : "border-slate-200 bg-white hover:border-amber-300"
            } ${column ? "text-left text-sm" : ""}`}
          >
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
