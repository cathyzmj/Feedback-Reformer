@AGENTS.md

# Breadcrumb: team guide

Hackathon prototype. A small studio tests a level change (A vs B). Players play a
short 3D puzzle and answer 4 questions. Breadcrumb tracks their
movement, tags friction live, checks what they said against what they did, and
tells the studio what to fix.

Judging: user and problem 25%, business viability 40%, prototype completeness 35%
(the core flow must run from input to result).

## The flow (what the demo must show, in order)

1. **Player simulation:** play the 3D level, then answer 4 questions.
   - Level: find the crate, push it onto the pressure plate, the bridge rises,
     cross, climb the dais, collect the star.
   - Test A: no hints. The crate looks like stone decor, there's no link from plate to bridge,
     and a sharp step at the dais needs a jump.
   - Test B: hints. The crate is wooden with a glowing rim, a glow line runs from the plate to the
     bridge, and a ramp leads onto the dais.
   - The 4 questions (timed, one at a time; `components/playtest/Questions.tsx`):
     1. How easy was it to figure out what to do? (Very hard … Very easy, 1–5)
     2. Overall, how much did you enjoy this level? (Not at all … Loved it, 1–5)
     3. Which part was hardest? A draggable bar chart, 0 (not hard) to 5 (very hard).
     4. How much did you enjoy each part? The same chart, −5 to +5.
     Both charts list Finding the crate, Pushing the crate, Crossing the gap, Reaching the star
     (`SectionChart.tsx`; mouse, touch, arrow keys). Parts the player never reached are optional
     and left out of the averages.
2. **Monitor with detection tags:** a pixel top-down replay of the run, with a dashed box
   following the player and badges popping up as they're detected. It also runs live while
   someone plays.
3. **Analyse, then show 3 suggestions with evidence:** compare A vs B, said vs did, and
   raw vs clean answers. The top 3 recommendations, each with numbers (% of players, seconds
   spent on the step).
4. **Final recommendation on next steps:** a verdict (Ship B / Tweak / Rework / Need more data)
   plus what to test next.

## Detection badges (rules, not AI; see `src/lib/playtest/detect.ts`)

| Badge | Step | Rule |
|---|---|---|
| `CAMERA_PAN_LOOP` | Discovery | Full camera spin in 4 s, 540° in total, or walked 2.2× the direct distance before finding the crate |
| `LOW_AFFORDANCE` | Affordance | ≥ 3 s within 2 m of the crate without pushing, or ≥ 2 dead clicks (F key) |
| `GEOMETRY_SNAG` | Any | Move key held ≥ 1 s while moving < 0.15 m |
| `CAUSAL_DISCONNECT` | Mechanics | Plate pressed, but > 6 s to step onto the bridge |
| `FAST_PROGRESSION` | Any (positive) | Step finished under target time with no friction badge |

**Said vs did:** a player is flagged when they say "easy" (4–5) but their behaviour score
(`didEase`) is ≤ 2.5 or they hit 2+ friction badges, without rating any of those parts 3+ for
difficulty; when they rate no part above 1 despite 2+ friction badges; or when they answer in
under 3 s (careless). Flagged answers are
left out of the "clean" view. Behaviour metrics always use every run.

**AI-written fixes:** the detectors and the verdict are rules. Only the wording and ranking of the
top 3 fixes comes from an LLM via OpenRouter (`OPENROUTER_API_KEY`; main model `OPENROUTER_MODEL`,
default DeepSeek V4.1 Flash; backup `OPENROUTER_BACKUP_MODEL`, default Qwen4 Max, tried when the main one fails). Reasoning is turned off for speed where the model allows it.
The model sees aggregated numbers only, never player runs. If its text has any number that isn't in
the data, it's thrown away. It's cached per data change and regenerated at most once a minute.
`stats.fixesBy` says who wrote the fixes, and the monitor shows it under "Top 3 fixes".
Set `FEEBACKER_AI=off` to force the rule-based fixes.

## Data contract (do not change without telling the team)

`src/lib/playtest/types.ts`

- **Grid:** the level is a 20 × 14 grid of 1-unit tiles. 3D position (x, z) is the same as
  tile (x, z) on the pixel map, so no conversion is needed.
- **`Sample`:** `[t, x, z, y, yaw, moveHeld, crateX, crateZ]`, recorded every 100 ms
  (200 ms for simulated runs).
- **`GameEvent`:** `start`, `crate_found`, `push_start`, `plate_on`, `island_reached`, `star`,
  `fall`, `interact_miss`, `quit`, `timeout`.
- **`StatedAnswers`:** `ease` and `enjoy` (1–5), `difficulty` (0–5) and `sections` (−5 to +5) per part (`crate` / `push` / `cross` / `star`),
  `answerMs`. `hardest` and `replay` only exist on runs saved before the chart.
- **`PlayRun`:** a run, with its `analysis` (`RunAnalysis`: badges, time per step, path
  redundancy, didEase, flags).
- **`PlaytestStats`:** what the monitor reads: A vs B metrics, said vs did, detection
  accuracy, recommendations and the verdict.

`src/lib/playtest/level.ts` is the single description of the level (positions, floor
heights, solid blocks, `tileKind()` for drawing pixels). The game, the simulator and the
monitor all read it.

## API

| Route | What |
|---|---|
| `POST /api/playtest/assign` `{v?: "A"\|"B"}` | Alternating A/B, returns `{runId, variant}` |
| `POST /api/playtest/run` | The game posts the whole run so far every ~2 s (`live: true`) and once at the end. The server runs the detectors and returns the analysis |
| `GET /api/playtest/run?id=` | Full run with samples (for the replay) |
| `GET /api/playtest/stats?source=sim\|real\|all` | `PlaytestStats` for the monitor (poll every 1–2 s). `liveRunId` = a run being played right now |
| `POST /api/admin/playtest` `{action:"simulate", n:200}` or `{action:"reset", source}` | Seed 200 simulated runs, or reset (needs the `x-admin-key` header if `ADMIN_KEY` is set) |

## File map and owners

| Area | Files | Status |
|---|---|---|
| Contract and level | `src/lib/playtest/types.ts`, `level.ts` | Done (draft) |
| Detectors | `src/lib/playtest/detect.ts` | Done |
| Simulator (200 runs, known personas) | `src/lib/playtest/simulate.ts` | Done |
| Analysis, recommendations, verdict | `src/lib/playtest/insights.ts` | Done |
| AI-written top 3 fixes (OpenRouter) | `src/lib/playtest/aiFixes.ts`, used by `/api/playtest/stats` | Done. Rewrites the rule-based fixes from aggregated numbers; falls back to rules with no key |
| Storage | `src/lib/store.ts` (Supabase table `playtest_runs`, or local `.data/db.json`) | Done |
| 3D level engine (three.js) | `src/components/playtest/engine.ts` | Draft, playable: push, plate, bridge, snag step, star all work. Art polish welcome |
| Game page + 4 questions | `src/app/playtest/page.tsx`, `src/components/playtest/PlaytestGame.tsx` | Done, tested end to end (`/playtest`, `?v=A`/`?v=B` forces a build, `?debug` exposes `window.__game`) |
| Monitor: pixel replay, badges, A vs B charts, suggestions, verdict | `src/app/monitor/page.tsx`, `src/components/monitor/` (see Screens) | Done: four screens (`/monitor`, `?key=` for admin). Frontend team: polish |
| Pitch | slides, demo script, backup video | To do |

The product is called **Breadcrumb** (the repo folder is still `questline`; live at https://feedbacker-gules.vercel.app). The old survey prototype (`/s`, `/play/a`, `/play/b`, `/dashboard`, `src/lib/survey.ts` etc.)
still works but is no longer the main story. Reuse its styling (`globals.css` tokens:
page, surface, muted, line, ink, gold, ember, clean, warn, bad; Cinzel display font).

## Screens

**Player side (`/`, `components/home/HomeStage.tsx`):** two games start together and stop after 15 s
(`HOME_PLAY_MS` in `lib/playtest/roster.ts`): a real player on build B and one simulated build A
player replayed in 3D, then the 4 questions. A time-up is the `timeout` event, not `quit`, so it
isn't scored as giving up or counted against completion. QR bottom right opens `/playtest`
(no time limit). On phones the game is always horizontal (turned in CSS if the phone is upright)
with a control bar at the bottom, and `/` sends phones straight to `/playtest`.

**Studio monitor (`/monitor`):** four screens with a bottom bar (`#wall`, `#data`, `#fixes`,
`#verdict`; ← → also switch). All playback starts at 4× speed.
1. `Wall.tsx`: 5 × 4 recordings on one clock (rows 1-2 = A, rows 3-4 = B), 10 per group per page
   out of 100, or a list. Right 35%: counters (all players or the 20 shown) and an event feed.
2. `DataView.tsx`: A vs B, time per step, problem rates, said vs did.
3. `FixesView.tsx`: top 3 with a looping cut from a typical recording, the rest listed below.
4. Recommendation (in `Monitor.tsx`): verdict and next steps.

`GET /api/playtest/runs` returns every run summary (it seeds 200 simulated players if there are
none); `?ids=a,b` returns those runs with samples. `draw.ts` is the one top-down renderer.

## Commands

```bash
npm install
npm run dev        # http://localhost:3000
npm run lint
npm run build
npx tsc --noEmit
```

To seed data with no UI:

```bash
curl -X POST localhost:3000/api/admin/playtest -H 'content-type: application/json' -d '{"action":"simulate","n":200}'
```

## Rules

- Original art and names only. "Infinity Nikki-style" is a reference for the pitch, not for assets:
  no characters, icons, UI or textures from it (or from CS:GO etc.).
- Keys stay server-side (`SUPABASE_SERVICE_ROLE_KEY`, `OPENROUTER_API_KEY`, `ADMIN_KEY`).
  Never commit `.env.local`.
- Next.js 16 with Cache Components: no `export const dynamic`. In a server page, don't read
  `searchParams` without Suspense; read `location.search` in a client component instead.
- Watch for these lint rules: `react-hooks/set-state-in-effect`, impure calls (`Date.now`,
  `performance.now`, `Math.random`) during render, and `location.href =` (use `router.push`).
- Don't claim Day-1 retention or uninstall data: a 2-minute session can't measure them. Say "quit before finishing".
- 20 live players show a direction, not proof. Use the 200 simulated runs for dashboard numbers.
