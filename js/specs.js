/* What a logger card logs: a library movement (optionally with the day's
   prescription from its block) or a station block. One shape for both. */
import { S, findMove } from "./store.js";
import { prescription } from "./plan.js";
import { kgStep } from "./util.js";
import { mergeHistory, liftHistory } from "./history.js";

export const slug = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 24) || "station";

export function allSessions() {
  return mergeHistory(S.history, Object.values(S.remote?.files || {}));
}

export function findBlock(date, bid) {
  const blocks = S.plan?.days?.[date]?.blocks || [];
  const i = blocks.findIndex((b) => b && b.bid === bid);
  return i >= 0 ? { block: blocks[i], index: i } : null;
}

export function moveSpec(m, block) {
  const rx = prescription(block, m);
  return { id: m.id, name: m.name, spinal: !!m.spinal, kg: rx.kg ?? m.kg, reps: rx.reps, m: null, secs: null, step: kgStep(m, m.kg), rx, lib: m, station: false, bid: block?.bid || "", cue: coachCue(m.id, block) };
}

export function stationSpec(b) {
  const id = b.id || slug(b.label);
  const lastKg = (() => { const h = liftHistory(allSessions(), id)[0]; return h ? h.sets[h.sets.length - 1].kg : null; })();
  const hasM = b.m != null || b.metres != null;
  const hasSecs = b.secs != null || b.time != null;
  const hasReps = b.reps != null;
  const kg = b.kg != null ? +b.kg : lastKg ?? 0;
  return {
    id, name: b.label || b.name || id, spinal: !!b.spinal, kg,
    reps: hasReps ? +b.reps : null,
    m: hasM ? +(b.m ?? b.metres) : (!hasSecs && !hasReps ? 0 : null),
    secs: hasSecs ? +(b.secs ?? b.time) : null,
    step: +b.step || kgStep(null, kg), mStep: +b.m_step || 5,
    rx: prescription(b, { sets: 1, reps: 1 }), lib: null, station: true, bid: b.bid || "", cue: coachCue(id, b),
  };
}

/** Spec for a card, from a movement id and (optionally) the block it sits in. */
export function specFor(id, bid, date = S.ui.selectedDate) {
  const f = bid ? findBlock(date, bid) : null;
  if (f && f.block.type === "station") return stationSpec(f.block);
  const m = findMove(id);
  return m ? moveSpec(m, f?.block) : null;
}

/** The card's current (possibly edited) values. */
export function current(spec) {
  const u = S.ui;
  return {
    kg: u.editKg[spec.id] ?? spec.kg,
    reps: spec.reps == null ? null : u.editReps[spec.id] ?? spec.reps,
    m: spec.m == null ? null : u.editM[spec.id] ?? spec.m,
    secs: spec.secs == null ? null : u.editSecs[spec.id] ?? spec.secs,
    rpe: u.editRpe[spec.id] ?? null,
    confirmed: !!u.rpeConfirmed[spec.id],
    sym: u.editSym[spec.id] ?? null,
  };
}

/** Coach cue for a lift: the day's block `cue` wins, else plan.movements[].cue. */
export function coachCue(id, block) {
  if (block && block.cue) return String(block.cue);
  const pm = Array.isArray(S.rawPlan?.movements) ? S.rawPlan.movements.find((x) => x && x.id === id) : null;
  return pm && pm.cue ? String(pm.cue) : "";
}
