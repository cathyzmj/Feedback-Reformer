# Feedbacker

Beta-test surveys that play like a quest. Players earn rewards module by module (saved as they go),
and every response gets an explainable **effort score** so the studio only acts on answers people actually thought about.

Built for the *Build the Case* hackathon. The plan is in `../build-the-case-plan-v2.md`.

## Run it

```bash
npm install
cp .env.example .env.local   # optional: works with no keys (local JSON store + offline analysis)
npm run dev
```

| URL | What |
|---|---|
| `/s` | Entry link: alternates A/B. `/s?v=B` forces Questline (use this for the judges' QR code) |
| `/play/b` | Variant B: quest map, one question per screen, reward + save after each module |
| `/play/a` | Variant A (control): one long plain page, reward only at the end |
| `/dashboard` | Studio dashboard: live feed, **Clean data** toggle, A/B, detector accuracy, AI recommendations, QR |

On the dashboard, click **Seed 200 simulated** to load the simulated players, then flip **Clean data**.

## Deploy (Vercel + Supabase)

1. Supabase → new project → SQL editor → run `supabase/schema.sql`.
2. Vercel → import this repo → add env vars `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENROUTER_API_KEY`,
   `OPENROUTER_MODEL`, `ADMIN_KEY` (and optionally `NEXT_PUBLIC_SITE_URL`).
3. Open `/dashboard?key=YOUR_ADMIN_KEY` and seed simulated players.

Without the Supabase vars the app falls back to `.data/db.json`, which works locally but **does not persist on Vercel**.

## How it works

- **Effort score** (`src/lib/scoring.ts`): starts at 100. Speeding (< 2 s/question in a module) −25, straight-lining (all ratings equal) −25,
  failed attention check −40, lazy open answer (< 5 chars) −15, AI off-topic / inconsistent −15 each.
  ≥ 75 careful (unlocks the bonus chest) · 50–74 check · < 50 low (excluded from clean results).
  The base reward is always paid. Rewards depend on effort, never on what the player says.
- **Simulated players** (`src/lib/simulate.ts`): seeded, variant B only, with ground-truth labels. They include a *subtle careless*
  persona the rules partly miss, so detection isn't a suspicious 100%. Seed 42 gives Level 2 **3.73 → 3.29**, **86%** detection and **1** false alarm.
- **A/B panels use real players only.** Simulated rows never count as A/B evidence.
- **AI analysis** (`src/lib/analysis.ts`): one OpenRouter call returns themes, recommendations and off-topic / inconsistent flags as JSON (validated with zod).
  The result is cached, so the dashboard never waits on the model. With no key it falls back to an offline keyword analysis, clearly labelled.
- **Security**: all keys stay server-side. The browser only calls `/api/*`, and Supabase tables have RLS on with no public policies.

## File map (who owns what)

| Area | Files |
|---|---|
| Shared contract | `src/lib/types.ts`, `src/lib/survey.ts` (questions, rewards, thresholds) |
| Player UI | `src/components/QuestSurvey.tsx`, `QuestionCard.tsx`, `Chest.tsx`, `ClassicSurvey.tsx` |
| Backend | `src/app/api/*`, `src/lib/store.ts`, `src/lib/scoring.ts`, `supabase/schema.sql` |
| Data + AI | `src/lib/simulate.ts`, `src/lib/textBank.ts`, `src/lib/analysis.ts` |
| Dashboard | `src/components/Dashboard.tsx`, `src/lib/stats.ts` |
