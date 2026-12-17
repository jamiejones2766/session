# Session v3 (beta)

The upgraded gym logger, served at `/session/beta/` next to the original app at `/session/`.
Same origin, so it reads and writes the **same phone data** (same localStorage keys) and the
same repo files. Use one app or the other during a session, not both at once.

No build step: plain ES modules. Self-tests run in the browser at `beta/tests/`.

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

## Session files (`data/sessions/*.json`)

Same shape as before. New optional fields:

- the file itself: `file` (its own repo path)
- steps: `block_id`, `secs`
- sets: `edited` (changed after logging), `rpe_carried` (effort carried over from the previous set and not re-tapped), `block_id`
- station sets: `kind: "station"`, `m`, `secs`

`sym` stays separate from `rpe`. Filenames now include seconds plus a 4-character suffix
(`2026-12-17-18-41-07-a4xz.json`), so two saves in one minute can't collide.

## Swapping it in

When the beta has done a few real sessions: copy `beta/*` over the root files (`index.html`, `sw.js`,
`manifest.json`, plus the new `styles.css`, `js/`, `tests/`). Delete the root `app.js` and
change the manifest name back to "Session".
