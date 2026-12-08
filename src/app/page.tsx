import Link from "next/link";

export default function Home() {
  return (
    <main className="starfield flex flex-1 flex-col items-center justify-center gap-8 px-6 py-16 text-center">
      <p className="text-xs uppercase tracking-[0.3em] text-gold-ink">Build the Case · prototype</p>
      <h1 className="font-display text-5xl font-bold text-gold-ink sm:text-6xl">Feedbacker</h1>
      <p className="max-w-xl text-lg text-slate-700">
        Playtests for small studios. Players play a level and answer three questions. Feedbacker watches how
        they move, tags the friction, and checks what they said against what they did.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/playtest" className="rounded-full bg-gold px-6 py-3 font-semibold text-ink hover:bg-gold-soft">
          Play the level (A/B)
        </Link>
        <Link href="/monitor" className="rounded-full border border-line px-6 py-3 font-semibold text-slate-800 hover:border-gold/60">
          Studio monitor
        </Link>
      </div>
      <p className="text-sm text-slate-500">
        Force a build: <Link className="underline" href="/playtest?v=A">A (no hints)</Link> ·{" "}
        <Link className="underline" href="/playtest?v=B">B (hints)</Link> · Old survey prototype:{" "}
        <Link className="underline" href="/dashboard">dashboard</Link>
      </p>
    </main>
  );
}
