"use client";

import confetti from "canvas-confetti";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BETA_RECAP,
  BONUS_REWARD,
  CURRENCY,
  GAME_NAME,
  MODULE_REWARD,
  MODULES,
  getModule,
} from "@/lib/survey";
import type { AnswerValue, ModuleId, SaveModulesResponse } from "@/lib/types";
import Chest from "./Chest";
import QuestionCard from "./QuestionCard";
import { clearSession, useAssignment } from "./useAssignment";

type Stage = "intro" | "map" | "question" | "saving" | "reward" | "finale";

const TOTAL = MODULES.length * MODULE_REWARD;

function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      setV(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

function burst() {
  confetti({
    particleCount: 90,
    spread: 70,
    origin: { y: 0.45 },
    colors: ["#f5c451", "#fce7a8", "#fb7a3c", "#2dd4bf"],
    disableForReducedMotion: true,
  });
}

function GlimmerIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden>
      <path d="M8 0 L10 6 L16 8 L10 10 L8 16 L6 10 L0 8 L6 6 Z" fill="#f5c451" />
    </svg>
  );
}

export default function QuestSurvey() {
  const router = useRouter();
  const { assignment, error } = useAssignment("B");
  const [stage, setStage] = useState<Stage>("intro");
  const [done, setDone] = useState<ModuleId[]>([]);
  const [active, setActive] = useState<ModuleId | null>(null);
  const [qIndex, setQIndex] = useState(0);
  const [lastSave, setLastSave] = useState<SaveModulesResponse | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const answers = useRef<Record<string, AnswerValue>>({});
  const timings = useRef<Record<string, number>>({});
  const shownAt = useRef(0);

  // Restore progress if the player reloads mid-survey
  useEffect(() => {
    if (!assignment) return;
    const raw = sessionStorage.getItem(`questline:done:${assignment.responseId}`);
    if (raw) {
      const saved = JSON.parse(raw) as ModuleId[];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing from browser-only storage
      setDone(saved);
      if (saved.length) setStage(saved.length >= MODULES.length ? "finale" : "map");
    }
  }, [assignment]);

  if (error) return <Shell><p className="text-center text-bad">Couldn&apos;t start: {error}</p></Shell>;
  if (!assignment) return <Shell><p className="text-center font-display text-gold-soft">Lighting your lantern…</p></Shell>;

  const order = assignment.moduleOrder;
  const nextUp = order.find((id) => !done.includes(id)) ?? null;
  const earned = done.length * MODULE_REWARD;

  function startModule(id: ModuleId) {
    setActive(id);
    setQIndex(0);
    answers.current = {};
    timings.current = {};
    shownAt.current = performance.now();
    setStage("question");
  }

  async function save(id: ModuleId) {
    setStage("saving");
    setSaveError(null);
    try {
      const res = await fetch("/api/save-module", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          responseId: assignment!.responseId,
          modules: [{ moduleId: id, answers: answers.current, timingsMs: timings.current, completedAt: new Date().toISOString() }],
        }),
      });
      if (!res.ok) throw new Error(`Save failed (${res.status})`);
      const out = (await res.json()) as SaveModulesResponse;
      const nextDone = done.includes(id) ? done : [...done, id];
      setDone(nextDone);
      sessionStorage.setItem(`questline:done:${assignment!.responseId}`, JSON.stringify(nextDone));
      setLastSave(out);
      setStage("reward");
      setTimeout(burst, 250);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
      setStage("question");
    }
  }

  function answer(value: AnswerValue) {
    const def = getModule(active!);
    const q = def.questions[qIndex];
    timings.current[q.id] = Math.round(performance.now() - shownAt.current);
    answers.current[q.id] = value;
    if (qIndex < def.questions.length - 1) {
      setQIndex(qIndex + 1);
      shownAt.current = performance.now();
    } else {
      void save(def.id);
    }
  }

  return (
    <Shell>
      <Header earned={earned} />
      <AnimatePresence mode="wait">
        {stage === "intro" && (
          <Screen key="intro">
            <p className="text-xs uppercase tracking-[0.3em] text-gold/80">Closed beta · feedback questline</p>
            <h1 className="mt-2 font-display text-4xl font-bold text-gold-soft">{GAME_NAME}</h1>
            <div className="mt-6 rounded-2xl border border-night-600 bg-night-800/70 p-4 text-sm text-slate-300">
              <p className="mb-2 font-semibold text-slate-100">Your beta weekend so far</p>
              <ul className="space-y-1.5">
                {BETA_RECAP.map((l) => (
                  <li key={l} className="flex gap-2"><span className="text-gold">✦</span>{l}</li>
                ))}
              </ul>
            </div>
            <div className="mt-5 flex items-center gap-4 rounded-2xl bg-gradient-to-r from-gold/15 to-transparent p-4">
              <Chest size={64} />
              <div className="text-sm">
                <p className="font-semibold text-gold-soft">4 short quests · about 3 minutes</p>
                <p className="text-slate-300">
                  {MODULE_REWARD} {CURRENCY} after each one, saved as you go, plus a bonus chest for careful explorers.
                </p>
              </div>
            </div>
            <button onClick={() => setStage("map")} className="mt-6 w-full rounded-full bg-gold py-4 text-lg font-semibold text-night-950 glow-gold">
              Begin the questline
            </button>
          </Screen>
        )}

        {stage === "map" && (
          <Screen key="map">
            <h2 className="font-display text-2xl font-bold text-gold-soft">Quest map</h2>
            <p className="mt-1 text-sm text-slate-400">
              {done.length} / {order.length} quests · {TOTAL} {CURRENCY} + bonus chest available
            </p>
            <QuestMap order={order} done={done} nextUp={nextUp} onStart={startModule} />
          </Screen>
        )}

        {(stage === "question" || stage === "saving") && active && (
          <Screen key={`q-${active}`}>
            <QuestionHeader moduleId={active} qIndex={qIndex} />
            <AnimatePresence mode="wait">
              <motion.div
                key={getModule(active).questions[qIndex].id}
                initial={{ opacity: 0, x: 40 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -40 }}
                transition={{ duration: 0.15 }}
                className="mt-6"
              >
                {stage === "saving" ? (
                  <p className="py-16 text-center font-display text-gold-soft">Saving your answers…</p>
                ) : (
                  <QuestionCard
                    key={getModule(active).questions[qIndex].id}
                    question={getModule(active).questions[qIndex]}
                    onAnswer={answer}
                  />
                )}
              </motion.div>
            </AnimatePresence>
            {saveError && (
              <div className="mt-4 rounded-xl border border-bad/50 bg-bad/10 p-3 text-sm text-bad">
                {saveError}.{" "}
                <button className="underline" onClick={() => save(active)}>Try again</button>
              </div>
            )}
          </Screen>
        )}

        {stage === "reward" && active && (
          <Screen key={`reward-${active}`}>
            <RewardPanel
              place={getModule(active).place}
              amount={MODULE_REWARD}
              allDone={done.length >= order.length}
              onNext={() => setStage(done.length >= order.length ? "finale" : "map")}
            />
          </Screen>
        )}

        {stage === "finale" && (
          <Screen key="finale">
            <Finale bonus={!!lastSave?.bonusUnlocked} earned={earned} onRestart={() => {
              clearSession();
              router.push("/s?v=B");
            }} />
          </Screen>
        )}
      </AnimatePresence>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="starfield flex flex-1 justify-center">
      <div className="flex w-full max-w-md flex-col px-5 pb-10 pt-4">{children}</div>
    </main>
  );
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -16 }}
      transition={{ duration: 0.25 }}
      className="flex flex-col"
    >
      {children}
    </motion.section>
  );
}

function Header({ earned }: { earned: number }) {
  return (
    <div className="mb-6 flex items-center justify-between text-sm">
      <span className="font-display font-bold tracking-wide text-gold-soft">Questline</span>
      <span className="flex items-center gap-1.5 rounded-full border border-gold/30 bg-night-800/80 px-3 py-1 font-semibold text-gold-soft">
        <GlimmerIcon /> {earned} {CURRENCY}
      </span>
    </div>
  );
}

function QuestMap({
  order,
  done,
  nextUp,
  onStart,
}: {
  order: ModuleId[];
  done: ModuleId[];
  nextUp: ModuleId | null;
  onStart: (id: ModuleId) => void;
}) {
  const xs = [30, 70, 30, 70]; // zig-zag, % of width
  const rowH = 120;
  return (
    <div className="relative mt-6" style={{ height: order.length * rowH }}>
      <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 100 ${order.length * rowH}`} preserveAspectRatio="none" aria-hidden>
        <path
          d={order
            .map((_, i) => `${i === 0 ? "M" : "L"} ${xs[i % 4]} ${i * rowH + 40}`)
            .join(" ")}
          fill="none"
          stroke="#f5c45155"
          strokeWidth="1.2"
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {order.map((id, i) => {
        const def = getModule(id);
        const isDone = done.includes(id);
        const isNext = id === nextUp;
        return (
          <div
            key={id}
            className="absolute flex -translate-x-1/2 flex-col items-center text-center"
            style={{ left: `${xs[i % 4]}%`, top: i * rowH }}
          >
            <motion.button
              disabled={!isNext}
              onClick={() => onStart(id)}
              animate={isNext ? { scale: [1, 1.08, 1] } : { scale: 1 }}
              transition={isNext ? { repeat: Infinity, duration: 1.8 } : undefined}
              className={`flex h-20 w-20 items-center justify-center rounded-full border-2 text-2xl ${
                isDone
                  ? "border-clean bg-clean/15 text-clean"
                  : isNext
                    ? "border-gold bg-gold/20 text-gold-soft glow-gold"
                    : "border-night-600 bg-night-800 text-slate-600"
              }`}
              aria-label={`${def.place}: ${isDone ? "complete" : isNext ? "start" : "locked"}`}
            >
              {isDone ? "✓" : isNext ? <Chest size={46} /> : "🔒"}
            </motion.button>
            <p className={`mt-1.5 text-sm font-semibold ${isNext ? "text-gold-soft" : "text-slate-300"}`}>{def.place}</p>
            <p className="text-xs text-slate-500">
              {def.topic} · {isDone ? "claimed" : `+${MODULE_REWARD}`}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function QuestionHeader({ moduleId, qIndex }: { moduleId: ModuleId; qIndex: number }) {
  const def = getModule(moduleId);
  return (
    <div>
      <p className="text-xs uppercase tracking-[0.25em] text-gold/80">{def.topic}</p>
      <h2 className="font-display text-2xl font-bold text-gold-soft">{def.place}</h2>
      <div className="mt-3 flex gap-1.5">
        {def.questions.map((q, i) => (
          <span key={q.id} className={`h-1.5 flex-1 rounded-full ${i <= qIndex ? "bg-gold" : "bg-night-700"}`} />
        ))}
      </div>
    </div>
  );
}

function RewardPanel({ place, amount, allDone, onNext }: { place: string; amount: number; allDone: boolean; onNext: () => void }) {
  const [open, setOpen] = useState(false);
  const shown = useCountUp(open ? amount : 0);
  useEffect(() => {
    const t = setTimeout(() => setOpen(true), 150);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="flex flex-col items-center pt-6 text-center">
      <p className="text-xs uppercase tracking-[0.3em] text-clean">Quest complete</p>
      <h2 className="mt-1 font-display text-3xl font-bold text-gold-soft">{place}</h2>
      <div className="my-6"><Chest open={open} size={150} /></div>
      <p className="flex items-center gap-2 font-display text-4xl font-bold text-gold">
        <GlimmerIcon className="h-7 w-7" /> +{shown}
      </p>
      <p className="mt-1 text-slate-400">{CURRENCY} added to your account</p>
      <p className="mt-5 rounded-full border border-clean/40 bg-clean/10 px-4 py-2 text-sm text-clean">
        ✓ Saved. You keep this even if you leave now.
      </p>
      <button onClick={onNext} className="mt-8 w-full rounded-full bg-gold py-4 text-lg font-semibold text-night-950">
        {allDone ? "Open the final chest" : "Back to the map"}
      </button>
    </div>
  );
}

function Finale({ bonus, earned, onRestart }: { bonus: boolean; earned: number; onRestart: () => void }) {
  const total = earned + (bonus ? BONUS_REWARD : 0);
  const shown = useCountUp(total, 1400);
  useEffect(() => {
    burst();
    if (bonus) setTimeout(burst, 600);
  }, [bonus]);
  return (
    <div className="flex flex-col items-center pt-4 text-center">
      <p className="text-xs uppercase tracking-[0.3em] text-clean">Questline complete</p>
      <h2 className="mt-1 font-display text-3xl font-bold text-gold-soft">Thank you, explorer</h2>
      <div className="my-6 flex items-end gap-2">
        <Chest open size={110} />
        {bonus && <Chest open bonus size={130} />}
      </div>
      {bonus && (
        <p className="mb-3 rounded-full border border-violet-400/40 bg-violet-500/15 px-4 py-2 text-sm text-violet-200">
          ✦ Careful Explorer bonus: +{BONUS_REWARD} {CURRENCY}
        </p>
      )}
      <p className="flex items-center gap-2 font-display text-5xl font-bold text-gold">
        <GlimmerIcon className="h-8 w-8" /> {shown}
      </p>
      <p className="mt-1 text-slate-400">{CURRENCY} sent to your in-game mailbox</p>
      <p className="mt-6 text-sm text-slate-400">Your answers go straight to the {GAME_NAME} team.</p>
      <button onClick={onRestart} className="mt-8 text-sm text-slate-500 underline">
        Start again as a new tester
      </button>
    </div>
  );
}
