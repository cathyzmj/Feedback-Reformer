import Link from "next/link";

export default function Home() {
  return (
    <main className="starfield flex flex-1 flex-col items-center justify-center gap-8 px-6 py-16 text-center">
      <p className="text-xs uppercase tracking-[0.3em] text-gold/80">Build the Case · prototype</p>
      <h1 className="font-display text-5xl font-bold text-gold-soft sm:text-6xl">Questline</h1>
      <p className="max-w-xl text-lg text-slate-300">
        Beta surveys that play like a quest. Players earn rewards module by module, and the studio
        only sees answers people actually thought about.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/s" className="rounded-full bg-gold px-6 py-3 font-semibold text-night-950 hover:bg-gold-soft">
          Take the survey (A/B)
        </Link>
        <Link href="/dashboard" className="rounded-full border border-night-600 px-6 py-3 font-semibold text-slate-200 hover:border-gold/60">
          Studio dashboard
        </Link>
      </div>
      <p className="text-sm text-slate-500">
        Direct links: <Link className="underline" href="/play/b">Questline (B)</Link> ·{" "}
        <Link className="underline" href="/play/a">Classic (A)</Link>
      </p>
    </main>
  );
}
