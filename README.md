# Session v3

Phone-first gym logger (PWA) at `jamiejones2766.github.io/session/`. It reads `data/plan.json`
and commits finished sessions to `data/sessions/`.

No build step: plain ES modules (`index.html`, `styles.css`, `js/`, `sw.js`). The self-tests run in the
browser at `tests/`. Bump `CACHE` in `sw.js` when the shell changes.

`beta/` holds a copy used to trial changes at `/session/beta/` beside the live app. It shares the same
phone data, so use only one of them during a session.

## For the coach (writing `data/plan.json`)

Everything that already works keeps working. These are **new optional fields**; old files need no change.

### Per-day prescription on `movement` blocks

```jsonc
{ "type": "movement", "id": "dbbench", "sets": 4, "reps": 5, "kg": 26, "effort": "6-7", "rest": 120 }
```

- `sets` / `reps` drive the pips and the reps stepper for that day (the library is the fallback).
- `kg` is the day's target load; the stepper starts there. Logging still updates the phone's working kg.
- `effort` is shown as the target. `rest` (seconds) sets the automatic rest timer after each set (default 90).

### `station` blocks (new type: sled, lunges, carries, wall balls)

```jsonc
{ "type": "station", "id": "sledpush", "label": "Sled push 4 x 25 m", "kg": 152, "m": 25, "sets": 4, "rest": 90, "effort": "7", "spinal": false }
{ "type": "station", "id": "wallball", "label": "Wall balls", "kg": 6, "reps": 20, "secs": 60, "sets": 2 }
```

- Include whichever of `m` (metres), `reps` and `secs` (target time) apply. A stepper appears for each. With none, metres are used.
- `spinal: true` requires effort **and** symptom per set, like spinal lifts.
- Use a stable `id` so history and charts group across days.
- The original app ignores this block type, which is the intended behaviour.

### Optional `bid` on any block

Ticks are keyed by a stable block id derived from the block's type and label. Set `"bid": "..."` only if you
want to rename a step mid-day and keep its tick.

### Coach cues (v3.1)

`"cue": "Brace before unrack · drive through heels"` on a `plan.movements[]` entry shows on that lift
every time. A `cue` on a `movement` or `station` block overrides it for that day only. The athlete's own
notes (seat height, pin positions) are stored on the phone, never in the plan.

### Lift library and unplanned lifts (v3.2)

There is no LIFTS tab. Each job has moved:

- **Unplanned work:** "+ Add lift" on TODAY. The picker lists `plan.movements` first, then lifts logged in the
  last 42 days, then "Show all". "New lift" creates a phone-only lift: name, kg step, spinal yes/no.
- **History, working kg and notes:** LOG › By lift.

Lifts are never deleted, because past session files use their ids. `plan.movements` merges into the phone's
library as before. Phone-only lifts carry `added: "YYYY-MM-DD"`. To make one a plan lift, add a movement with
the same `id`.

### Watch pushes

Push only runs to the Garmin watch. Weighted and gym sessions are logged in this app, never pushed.

## Morning readiness (`data/readiness/YYYY-MM-DD.json`, v3.1)

The coaching chat already writes one file a day from the Garmin data. The app reads today's file with the
plan and shows it on TODAY. If the file is missing, the app shows no readiness card. Fields the app uses:

- Numbers: `hrv_ms`, `hrv_7d_avg_ms`, `rhr_bpm`, `sleep_min`, `sleep_score`.
- `verdict`: `shorten`/`rest` show red, `hold` amber, anything else green.
- Text: `headline` and the `reasons[]` list. `context` is shown too, if it's text.
- `checks{}` (`hrv_below_45`, `rhr_50_or_more`, the sleep checks) highlight the matching number.
- `generated_at` is shown as the time of the reading.

The chat applies the plan's rules and sets the verdict; the app only displays it. Only the last 14 days
are kept on the phone.

## Plan changes (v3.1)

When a refresh changes any day from today to +7 (title, blocks added or removed, a changed prescription,
an edited coach note), TODAY shows a "Plan updated" card listing the changes until it's dismissed. Blocks
are matched by their stable id, so give a block a `bid` if you rename it and want it to read as changed
rather than removed and added.

## Session files (`data/sessions/*.json`)

Same shape as before. New optional fields:

- the file itself: `file` (its own repo path)
- steps: `block_id`, `secs`
- sets: `edited` (changed after logging), `rpe_carried` (effort carried over from the previous set and not re-tapped), `block_id`
- station sets: `kind: "station"`, `m`, `secs`
- `unplanned` (v3.2): ids of lifts added with "+ Add lift"; their sets carry `unplanned: true` and count only as `extra` in `plan_check`, never toward a planned lift.
- `plan_check` (v3.1): how this session compared with that day's plan:
  `{ status, planned_sets, done_sets, planned_steps, done_steps, lifts: [{ id, planned, done, status, plan_kg?, top_kg? }], extra: [ids] }`.
  - `status` is `done` (as planned), `partial` (modified: fewer sets, or a top set below the plan kg), `stopped` (any symptom 3+, or back = stop) or `missed`.
  - On lifting days the lifts decide it; on steps-only days (runs) the steps do.
  - `extra` lists lifts logged that weren't in the plan.

`sym` stays separate from `rpe`. Filenames now include seconds plus a 4-character suffix
(`2026-12-17-18-41-07-a4xz.json`), so two saves in one minute can't collide.

## History

v3 replaced the original single-file `app.js` (v2) on 17 Dec 2026. The v2 code is in git history at commit `7f13064`.
