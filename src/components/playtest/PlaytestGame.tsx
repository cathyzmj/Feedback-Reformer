"use client";

// Game page: assign A/B, play the 3D level (engine.ts), stream telemetry to the
// server every 2 s so the monitor can follow live, then ask 3 multiple-choice questions.
//
// UI rule: everything in this file is the same for build A and build B. The only
// differences between the builds live in the level itself (engine.ts), so the
// A/B comparison stays fair.

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { EASE_LABELS, HARDEST_LABELS, QUESTIONS, REPLAY_LABELS } from "@/lib/playtest/questions";
import type {
  AssignRunResponse,
  HardestPart,
  PlaytestStats,
  RunAnalysis,
  SaveRunRequest,
  StatedAnswers,
} from "@/lib/playtest/types";
import { createGame, type GameHandle } from "./engine";
import TouchPad from "./TouchPad";

// A phone held upright still gets a horizontal game: turn the page 90 degrees. Once the
// phone itself rotates (or Android locks it), the media query stops matching and this switches off.
const SIDEWAYS =
  "portrait:pointer-coarse:fixed portrait:pointer-coarse:left-[100vw] portrait:pointer-coarse:top-0 portrait:pointer-coarse:h-[100vw] portrait:pointer-coarse:w-[100dvh] portrait:pointer-coarse:origin-top-left portrait:pointer-coarse:rotate-90";

type Phase = "assigning" | "intro" | "playing" | "questions" | "sending" | "done";
type Device = "ok" | "no-webgl";

const LIVE_POST_MS = 2000;
const ADVANCE_MS = 280; // pause after picking an answer, so the choice registers before the next question

/** Can this browser draw the 3D level? */
function checkDevice(): Device {
  try {
    const c = document.createElement("canvas");
    return c.getContext("webgl2") || c.getContext("webgl") ? "ok" : "no-webgl";
  } catch {
    return "no-webgl";
  }
}

export default function PlaytestGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<GameHandle | null>(null);
  const timerRef = useRef<number | null>(null);
  const qStartRef = useRef(0);
  const [phase, setPhase] = useState<Phase>("assigning");
  const [device, setDevice] = useState<Device>("ok");
  const [run, setRun] = useState<AssignRunResponse | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [finished, setFinished] = useState(false); // reached the star (vs gave up)
  const [showKeys, setShowKeys] = useState(true);
  const [step, setStep] = useState(0); // which question is on screen
  const [ease, setEase] = useState<number | null>(null);
  const [hardest, setHardest] = useState<HardestPart | null>(null);
  const [replay, setReplay] = useState<number | null>(null);
  const [result, setResult] = useState<RunAnalysis | null>(null);
  const [avgMs, setAvgMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const v = new URLSearchParams(location.search).get("v")?.toUpperCase();
    fetch("/api/playtest/assign", { method: "POST", body: JSON.stringify({ v }) })
      .then((r) => {
        if (!r.ok) throw new Error(`assign ${r.status}`);
        return r.json();
      })
      .then((a: AssignRunResponse) => {
        setDevice(checkDevice());
        setRun(a);
        setPhase("intro");
      })
      .catch(() => setError("Couldn't start a session. Refresh to try again."));
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      gameRef.current?.dispose();
    };
  }, []);

  // H hides or shows the controls reminder while playing
  useEffect(() => {
    if (phase !== "playing") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "h") setShowKeys((s) => !s);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  function payload(live: boolean, answers: StatedAnswers | null): SaveRunRequest {
    const g = gameRef.current!;
    return { id: run!.runId, variant: run!.variant, live, samples: g.samples(), events: g.events(), answers };
  }
  const post = (body: SaveRunRequest) =>
    fetch("/api/playtest/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  function endPlay(reachedStar: boolean) {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    post(payload(true, null)).catch(() => undefined);
    qStartRef.current = performance.now();
    setFinished(reachedStar);
    setStep(0);
    setPhase("questions");
    if (reachedStar) {
      import("canvas-confetti")
        .then(({ default: confetti }) =>
          confetti({ particleCount: 90, spread: 70, origin: { y: 0.35 }, colors: ["#f5c451", "#ffd77a", "#8fe3c8", "#ffffff"] }),
        )
        .catch(() => undefined);
    }
  }

  function start() {
    if (!canvasRef.current || !run) return;
    setError(null);
    try {
      gameRef.current = createGame(canvasRef.current, { variant: run.variant, onFinish: () => endPlay(true) });
    } catch {
      setDevice("no-webgl");
      setError("Your browser couldn't start the 3D level. Try Chrome or Edge on a computer.");
      return;
    }
    // Phones play sideways. Android can lock it (needs fullscreen); iPhones can't, so SIDEWAYS turns the page instead.
    if (window.matchMedia("(pointer: coarse)").matches) {
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: "landscape") => Promise<void> };
      document.documentElement
        .requestFullscreen?.()
        ?.then(() => orientation.lock?.("landscape"))
        .catch(() => undefined);
    }
    canvasRef.current.focus();
    let ticks = 0;
    timerRef.current = window.setInterval(() => {
      setElapsed(gameRef.current?.elapsedMs() ?? 0);
      if (++ticks % (LIVE_POST_MS / 250) === 0) post(payload(true, null)).catch(() => undefined);
    }, 250);
    setPhase("playing");
  }

  function giveUp() {
    gameRef.current?.quit();
    endPlay(false);
  }

  function pick<T>(set: (v: T) => void, v: T) {
    set(v);
    if (step < 2) window.setTimeout(() => setStep((s) => Math.min(2, s + 1)), ADVANCE_MS);
  }

  async function submit() {
    if (ease === null || hardest === null || replay === null || !run) return;
    const answers: StatedAnswers = { ease, hardest, replay, answerMs: Math.round(performance.now() - qStartRef.current) };
    setPhase("sending");
    try {
      const res = await post(payload(false, answers));
      const body = (await res.json()) as { analysis: RunAnalysis };
      setResult(body.analysis);
      setPhase("done");
      // Compare with other players on the same build (shown only after the answers are in)
      fetch("/api/playtest/stats?source=all")
        .then((r) => r.json())
        .then((s: PlaytestStats) => setAvgMs(s.variants[run.variant]?.avgDurationMs ?? null))
        .catch(() => undefined);
    } catch {
      setError("Couldn't save your answers. Try again.");
      setPhase("questions");
    }
  }

  const answered = [ease, hardest, replay].filter((v) => v !== null).length;

  return (
    <main className={`relative h-dvh w-full overflow-hidden bg-[#cfe2f3] text-slate-800 ${phase === "playing" ? `select-none ${SIDEWAYS}` : ""}`}>
      {/* On touch screens the bottom 5rem is the control bar */}
      <canvas ref={canvasRef} tabIndex={0} className="absolute inset-0 h-full w-full touch-none outline-none pointer-coarse:h-[calc(100%-5rem)]" />

      {phase === "playing" && (
        <>
          <div className="pointer-events-none absolute left-4 top-4 rounded-xl bg-white/80 px-4 py-2 shadow-sm backdrop-blur">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-800">Objective</p>
            <p className="font-display text-lg font-semibold text-slate-900">Reach the star ★</p>
          </div>
          <div className="absolute right-4 top-4 flex items-center gap-2">
            <span className="rounded-full bg-white/80 px-3 py-1 font-mono text-sm tabular-nums text-slate-800 backdrop-blur">
              {(elapsed / 1000).toFixed(1)}s
            </span>
            <button
              onClick={giveUp}
              className="rounded-full bg-white/80 px-3 py-1 text-sm text-slate-700 backdrop-blur hover:bg-white"
            >
              Give up
            </button>
          </div>
          {showKeys ? (
            <div className="pointer-events-none absolute bottom-4 left-4 flex pointer-coarse:hidden flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-white/80 px-3 py-2 text-xs text-slate-700 shadow-sm backdrop-blur">
              <span className="flex items-center gap-1"><Key>W</Key><Key>A</Key><Key>S</Key><Key>D</Key> move</span>
              <span className="flex items-center gap-1"><Key wide>Space</Key> jump</span>
              <span className="flex items-center gap-1"><Key>Q</Key><Key>E</Key> look</span>
              <span className="flex items-center gap-1"><Key>F</Key> interact</span>
              <span className="flex items-center gap-1 text-slate-500"><Key>H</Key> hide</span>
            </div>
          ) : (
            <p className="pointer-events-none absolute bottom-4 left-4 pointer-coarse:hidden rounded-lg bg-white/70 px-2.5 py-1 text-xs text-slate-600 backdrop-blur">
              <Key>H</Key> show controls
            </p>
          )}
          <span className="pointer-events-none absolute bottom-4 right-4 pointer-coarse:bottom-24 rounded bg-white/60 px-2 py-0.5 font-mono text-[11px] text-slate-500">
            build {run?.variant}
          </span>
          <TouchPad game={() => gameRef.current} />
        </>
      )}

      {phase !== "playing" && (
        <div className="absolute inset-0 flex overflow-y-auto bg-[#cfe2f3]/60 p-4 backdrop-blur-sm">
          <div className="m-auto w-full max-w-lg rounded-2xl border border-amber-200/70 bg-white/95 p-6 shadow-xl sm:p-8">
            {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

            {phase === "assigning" && !error && (
              <div className="flex flex-col items-center gap-3 py-6 text-slate-600">
                <span className="h-6 w-6 animate-spin rounded-full border-2 border-amber-300 border-t-amber-600" />
                <p>Preparing your level…</p>
              </div>
            )}

            {phase === "intro" && run && (
              <div className="space-y-5 text-center">
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.3em] text-amber-800">Playtest · build {run.variant}</p>
                  <h1 className="font-display text-3xl font-bold text-slate-900">Skyward Courtyard</h1>
                  <p className="text-slate-700">Find a way to reach the star. There&apos;s no time limit. Play how you normally would.</p>
                </div>

                <p className="hidden rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900 pointer-coarse:block">
                  The level plays sideways: turn your phone, then use the bar at the bottom to move.
                </p>

                <div className="mx-auto grid w-fit grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 text-left text-sm text-slate-700 pointer-coarse:hidden">
                  <span className="flex gap-1"><Key>W</Key><Key>A</Key><Key>S</Key><Key>D</Key></span>
                  <span>or arrow keys to move</span>
                  <span className="flex gap-1"><Key wide>Space</Key></span>
                  <span>jump</span>
                  <span className="flex gap-1"><Key>Q</Key><Key>E</Key></span>
                  <span>or drag the mouse to look around</span>
                  <span className="flex gap-1"><Key>F</Key></span>
                  <span>interact</span>
                </div>

                <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
                  About a minute to play, then <b>3 quick questions</b>.
                </p>

                {device === "no-webgl" && !error && (
                  <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                    Your browser can&apos;t show 3D graphics. Try Chrome or Edge on a computer.
                  </p>
                )}

                <button
                  onClick={start}
                  disabled={device === "no-webgl"}
                  className="rounded-full bg-amber-400 px-10 py-3 text-lg font-semibold text-amber-950 shadow-sm transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Start
                </button>

                <p className="text-xs text-slate-500">We record how you move through the level to help the studio improve it.</p>
              </div>
            )}

            {(phase === "questions" || phase === "sending") && (
              <div className="space-y-5">
                <div className="text-center">
                  <p className="font-display text-2xl font-bold text-slate-900">{finished ? "★ Star collected!" : "Run ended"}</p>
                  <p className="mt-1 text-sm text-slate-600">
                    {finished ? "Nice. Three quick questions and you're done." : "No problem. Three quick questions and you're done."}
                  </p>
                </div>

                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-[0.25em] text-amber-800">
                    Question {step + 1} of 3
                  </p>
                  <div className="flex gap-1.5" aria-hidden>
                    {[0, 1, 2].map((i) => (
                      <span key={i} className={`h-2 w-6 rounded-full transition ${i <= step ? "bg-amber-400" : "bg-slate-200"}`} />
                    ))}
                  </div>
                </div>

                <div key={step} className="animate-[fadein_.2s_ease-out]">
                  {step === 0 && (
                    <Scale prompt={QUESTIONS[0].prompt} labels={EASE_LABELS} value={ease} onChange={(v) => pick(setEase, v)} />
                  )}
                  {step === 1 && (
                    <List
                      prompt={QUESTIONS[1].prompt}
                      options={(Object.keys(HARDEST_LABELS) as HardestPart[]).map((k) => [k, HARDEST_LABELS[k]])}
                      value={hardest}
                      onChange={(v) => pick(setHardest, v)}
                    />
                  )}
                  {step === 2 && (
                    <Scale prompt={QUESTIONS[2].prompt} labels={REPLAY_LABELS} value={replay} onChange={(v) => pick(setReplay, v)} />
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setStep((s) => Math.max(0, s - 1))}
                    disabled={step === 0 || phase === "sending"}
                    className="rounded-full border border-slate-300 px-5 py-2.5 text-sm text-slate-700 hover:bg-slate-50 disabled:invisible"
                  >
                    Back
                  </button>
                  {step < 2 ? (
                    <button
                      type="button"
                      onClick={() => setStep((s) => s + 1)}
                      disabled={(step === 0 ? ease : hardest) === null}
                      className="ml-auto rounded-full border border-slate-300 px-5 py-2.5 text-sm text-slate-700 hover:bg-slate-50 disabled:invisible"
                    >
                      Next
                    </button>
                  ) : (
                    <button
                      onClick={submit}
                      disabled={phase === "sending" || answered < 3}
                      className="ml-auto flex-1 rounded-full bg-amber-400 py-3 font-semibold text-amber-950 transition hover:bg-amber-300 disabled:opacity-50"
                    >
                      {phase === "sending" ? "Sending…" : answered < 3 ? "Pick an answer to finish" : "Finish"}
                    </button>
                  )}
                </div>
              </div>
            )}

            {phase === "done" && (
              <div className="space-y-5 text-center">
                <h2 className="font-display text-2xl font-bold text-slate-900">Thanks for playing</h2>
                {result && (
                  <div className="grid grid-cols-2 gap-3">
                    <Stat label="Your time" value={result.completed ? `${(result.durationMs / 1000).toFixed(1)}s` : "Not finished"} />
                    <Stat
                      label="Average on this build"
                      value={avgMs !== null ? `${(avgMs / 1000).toFixed(1)}s` : "…"}
                      note={
                        result.completed && avgMs !== null
                          ? Math.abs(result.durationMs - avgMs) < 1000
                            ? "Right on the average"
                            : result.durationMs < avgMs
                              ? "You were faster than average"
                              : "Most players find this level tricky"
                          : undefined
                      }
                    />
                  </div>
                )}
                {result && (
                  <p className="text-sm text-slate-600">
                    The studio can now replay your run and see {result.badges.length} key moment
                    {result.badges.length === 1 ? "" : "s"} from it.
                  </p>
                )}
                <div className="flex justify-center gap-3">
                  <Link href="/monitor" className="rounded-full bg-amber-400 px-6 py-2.5 font-semibold text-amber-950 hover:bg-amber-300">
                    See the studio view
                  </Link>
                  <button onClick={() => location.reload()} className="rounded-full border border-slate-300 px-6 py-2.5 text-slate-700 hover:bg-slate-50">
                    Play again
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

function Key({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <kbd
      className={`inline-flex h-6 items-center justify-center rounded-md border border-slate-300 border-b-[3px] bg-white font-mono text-[11px] font-semibold text-slate-800 ${
        wide ? "px-3" : "w-6"
      }`}
    >
      {children}
    </kbd>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
      <p className="text-xs uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      {note && <p className="mt-1 text-xs text-slate-600">{note}</p>}
    </div>
  );
}

/** 1-5 scale: five big buttons in a row, each with its number and label. */
function Scale({ prompt, labels, value, onChange }: { prompt: string; labels: string[]; value: number | null; onChange: (v: number) => void }) {
  return (
    <fieldset>
      <legend className="mb-3 text-lg font-semibold text-slate-900">{prompt}</legend>
      <div className="grid grid-cols-5 gap-2">
        {labels.map((label, i) => {
          const v = i + 1;
          const on = value === v;
          return (
            <button
              key={label}
              type="button"
              onClick={() => onChange(v)}
              aria-pressed={on}
              className={`flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border-2 px-1 py-2 text-center transition ${
                on ? "border-amber-500 bg-amber-100 text-amber-950" : "border-slate-200 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50"
              }`}
            >
              <span className="font-display text-xl font-bold">{v}</span>
              <span className="text-[11px] leading-tight">{label}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Pick-one list with large rows. */
function List<T extends string>({
  prompt,
  options,
  value,
  onChange,
}: {
  prompt: string;
  options: [T, string][];
  value: T | null;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-3 text-lg font-semibold text-slate-900">{prompt}</legend>
      <div className="grid gap-2">
        {options.map(([v, label]) => {
          const on = value === v;
          return (
            <button
              key={v}
              type="button"
              onClick={() => onChange(v)}
              aria-pressed={on}
              className={`flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm transition ${
                on ? "border-amber-500 bg-amber-100 font-semibold text-amber-950" : "border-slate-200 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50"
              }`}
            >
              <span className={`h-4 w-4 shrink-0 rounded-full border-2 ${on ? "border-amber-600 bg-amber-500" : "border-slate-300"}`} />
              {label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
