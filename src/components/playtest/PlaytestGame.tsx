"use client";

// Game page: assign A/B, play the 3D level (engine.ts), stream telemetry to the
// server every 2 s so the monitor can follow live, then ask 3 multiple-choice questions.

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { EASE_LABELS, HARDEST_LABELS, QUESTIONS, REPLAY_LABELS } from "@/lib/playtest/questions";
import type { AssignRunResponse, HardestPart, RunAnalysis, SaveRunRequest, StatedAnswers } from "@/lib/playtest/types";
import { createGame, type GameHandle } from "./engine";
import TouchPad from "./TouchPad";

// A phone held upright still gets a horizontal game: turn the page 90 degrees. Once the
// phone itself rotates (or Android locks it), the media query stops matching and this switches off.
const SIDEWAYS =
  "portrait:pointer-coarse:fixed portrait:pointer-coarse:left-[100vw] portrait:pointer-coarse:top-0 portrait:pointer-coarse:h-[100vw] portrait:pointer-coarse:w-[100dvh] portrait:pointer-coarse:origin-top-left portrait:pointer-coarse:rotate-90";

type Phase = "assigning" | "intro" | "playing" | "questions" | "sending" | "done";

const LIVE_POST_MS = 2000;

export default function PlaytestGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<GameHandle | null>(null);
  const timerRef = useRef<number | null>(null);
  const qStartRef = useRef(0);
  const [phase, setPhase] = useState<Phase>("assigning");
  const [run, setRun] = useState<AssignRunResponse | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [ease, setEase] = useState<number | null>(null);
  const [hardest, setHardest] = useState<HardestPart | null>(null);
  const [replay, setReplay] = useState<number | null>(null);
  const [result, setResult] = useState<RunAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const v = new URLSearchParams(location.search).get("v")?.toUpperCase();
    fetch("/api/playtest/assign", { method: "POST", body: JSON.stringify({ v }) })
      .then((r) => r.json())
      .then((a: AssignRunResponse) => {
        setRun(a);
        setPhase("intro");
      })
      .catch(() => setError("Couldn't start a session. Refresh to try again."));
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      gameRef.current?.dispose();
    };
  }, []);

  function payload(live: boolean, answers: StatedAnswers | null): SaveRunRequest {
    const g = gameRef.current!;
    return { id: run!.runId, variant: run!.variant, live, samples: g.samples(), events: g.events(), answers };
  }
  const post = (body: SaveRunRequest) =>
    fetch("/api/playtest/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  function endPlay() {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    post(payload(true, null)).catch(() => undefined);
    qStartRef.current = performance.now();
    setPhase("questions");
  }

  function start() {
    if (!canvasRef.current || !run) return;
    // Phones play sideways. Android can lock it (needs fullscreen); iPhones can't, so the rotate screen covers them.
    if (window.matchMedia("(pointer: coarse)").matches) {
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: "landscape") => Promise<void> };
      document.documentElement
        .requestFullscreen?.()
        ?.then(() => orientation.lock?.("landscape"))
        .catch(() => undefined);
    }
    gameRef.current = createGame(canvasRef.current, { variant: run.variant, onFinish: endPlay });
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
    endPlay();
  }

  async function submit() {
    if (ease === null || hardest === null || replay === null) return;
    const answers: StatedAnswers = { ease, hardest, replay, answerMs: Math.round(performance.now() - qStartRef.current) };
    setPhase("sending");
    try {
      const res = await post(payload(false, answers));
      const body = (await res.json()) as { analysis: RunAnalysis };
      setResult(body.analysis);
      setPhase("done");
    } catch {
      setError("Couldn't save your answers. Try again.");
      setPhase("questions");
    }
  }

  return (
    <main className={`relative h-dvh w-full overflow-hidden bg-[#cfe2f3] text-slate-800 ${phase === "playing" ? `select-none ${SIDEWAYS}` : ""}`}>
      {/* On touch screens the bottom 5rem is the control bar */}
      <canvas ref={canvasRef} tabIndex={0} className="absolute inset-0 h-full w-full touch-none outline-none pointer-coarse:h-[calc(100%-5rem)]" />

      {phase === "playing" && (
        <>
          <div className="pointer-events-none absolute left-4 top-4 rounded-xl bg-white/75 px-4 py-2 shadow-sm backdrop-blur">
            <p className="text-xs uppercase tracking-widest text-amber-700">Objective</p>
            <p className="font-display text-lg font-semibold">Reach the star</p>
          </div>
          <div className="absolute right-4 top-4 flex items-center gap-3">
            <span className="rounded-full bg-white/75 px-3 py-1 font-mono text-sm backdrop-blur">{(elapsed / 1000).toFixed(1)}s</span>
            <button onClick={giveUp} className="rounded-full bg-white/75 px-3 py-1 text-sm backdrop-blur hover:bg-white">
              Give up
            </button>
          </div>
          <p className="pointer-events-none absolute bottom-4 left-4 hidden rounded-lg [@media(pointer:fine)]:block bg-white/70 px-3 py-2 text-xs backdrop-blur">
            WASD / arrows move · Space jump · Q E or drag to look · F interact
          </p>
          <span className="pointer-events-none absolute bottom-4 right-4 pointer-coarse:bottom-24 rounded bg-white/60 px-2 py-0.5 font-mono text-[11px] text-slate-500">
            build {run?.variant}
          </span>
          <TouchPad game={() => gameRef.current} />
        </>
      )}

      {phase !== "playing" && (
        <div className="absolute inset-0 flex overflow-y-auto bg-[#cfe2f3]/60 p-4 backdrop-blur-sm">
          <div className="m-auto w-full max-w-lg rounded-2xl border border-amber-200/70 bg-white/90 p-6 shadow-xl">
            {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

            {phase === "assigning" && <p className="text-center text-slate-500">Preparing your level…</p>}

            {phase === "intro" && run && (
              <div className="space-y-4 text-center">
                <p className="text-xs uppercase tracking-[0.3em] text-amber-700">Playtest · build {run.variant}</p>
                <h1 className="font-display text-3xl font-bold">Skyward Courtyard</h1>
                <p className="text-slate-600">Find a way to reach the star. There&apos;s no time limit. Play how you normally would.</p>
                <p className="hidden text-sm text-slate-600 [@media(pointer:coarse)]:block">
                  The level plays sideways: turn your phone, then use the bar at the bottom to move.
                </p>
                <ul className="mx-auto w-fit space-y-1 text-left text-sm text-slate-600 [@media(pointer:coarse)]:hidden">
                  <li><b>WASD</b> or arrows to move</li>
                  <li><b>Space</b> to jump</li>
                  <li><b>Q / E</b> or drag the mouse to look around</li>
                  <li><b>F</b> to interact</li>
                </ul>
                <button onClick={start} className="rounded-full bg-amber-400 px-8 py-3 font-semibold text-amber-950 hover:bg-amber-300">
                  Start
                </button>
              </div>
            )}

            {(phase === "questions" || phase === "sending") && (
              <div className="space-y-5">
                <p className="text-xs uppercase tracking-[0.3em] text-amber-700">3 quick questions</p>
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
                  disabled={phase === "sending"}
                  className="w-full rounded-full bg-amber-400 py-3 font-semibold text-amber-950 hover:bg-amber-300 disabled:opacity-60"
                >
                  {phase === "sending" ? "Sending…" : ease === null || hardest === null || replay === null ? "Answer all 3 to finish" : "Finish"}
                </button>
              </div>
            )}

            {phase === "done" && (
              <div className="space-y-4 text-center">
                <h2 className="font-display text-2xl font-bold">Thanks for playing</h2>
                {result && (
                  <p className="text-slate-600">
                    {result.completed ? `You reached the star in ${(result.durationMs / 1000).toFixed(1)}s.` : "Run saved."} The studio sees{" "}
                    {result.badges.length} moment{result.badges.length === 1 ? "" : "s"} from your run on the monitor.
                  </p>
                )}
                <div className="flex justify-center gap-3">
                  <Link href="/monitor" className="rounded-full bg-amber-400 px-6 py-2.5 font-semibold text-amber-950 hover:bg-amber-300">
                    Open the monitor
                  </Link>
                  <button onClick={() => location.reload()} className="rounded-full border border-slate-300 px-6 py-2.5 hover:bg-slate-50">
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

export function Choice<T extends string | number>({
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
