/* Pure analysis for the TODAY and LOG screens: planned vs done, what changed
   in a plan refresh, and the morning readiness read. No DOM, no state. */
import { prescription } from "./plan.js";
import { findStep } from "./session.js";
import { fmt } from "./util.js";

/** Same id rule as a station logger card. */
export const stationId = (b) => b.id || String(b.label ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 24) || "station";

export const STATUS_LABEL = { done: "as planned", partial: "modified", stopped: "stopped", missed: "not done" };

/**
 * Compare a planned day with what was logged for that date.
 * `sessions` is every session (live or finished) dated that day; their sets
 * and steps are pooled, so a split session still counts.
 * Returns { status, planned_sets, done_sets, planned_steps, done_steps, lifts, extra }.
 * status: done | partial | stopped | missed.
 */
export function planCheck(day, sessions, date, movements = []) {
  const blocks = (day && Array.isArray(day.blocks) ? day.blocks : []);
  const sets = sessions.flatMap((s) => s.sets || []);
  const pooled = { steps: sessions.flatMap((s) => s.steps || []) };
  const lifts = [];
  let plannedSets = 0, doneSets = 0, plannedSteps = 0, doneSteps = 0, stepStop = false;
  const planIds = new Set();
  blocks.forEach((b, i) => {
    if (!b || typeof b !== "object") return;
    if (b.type === "movement" || b.type === "station") {
      const id = b.type === "station" ? stationId(b) : b.id;
      planIds.add(id);
      const m = movements.find((x) => x.id === b.id);
      const rx = prescription(b, b.type === "station" ? { sets: 1, reps: 1 } : m);
      const mine = sets.filter((s) => s.id === id && !s.unplanned);
      const top = mine.length ? Math.max(...mine.map((s) => +s.kg || 0)) : null;
      const light = rx.kg != null && top != null && top < rx.kg - 0.01;
      const status = mine.some((s) => s.sym >= 3) ? "stopped" : !mine.length ? "missed" : mine.length >= rx.sets && !light ? "done" : "partial";
      lifts.push({ id, name: m?.name || b.label || b.name || id, planned: rx.sets, done: mine.length, status, ...(rx.kg != null ? { plan_kg: rx.kg } : {}), ...(top != null ? { top_kg: top } : {}) });
      plannedSets += rx.sets;
      doneSets += Math.min(rx.sets, mine.length);
    } else if (b.type === "step") {
      plannedSteps++;
      const st = findStep(pooled, date, b.bid, i);
      if (st) { doneSteps++; if (st.sym >= 3) stepStop = true; }
    }
  });
  // Lifts added with "+ Add lift" are extras even when the same lift is also planned that day.
  const extra = [...new Set(sets.filter((s) => s.unplanned || !planIds.has(s.id)).map((s) => s.id))];
  const any = sets.length || pooled.steps.length || sessions.some((s) => (s.rounds || []).length);
  let status;
  if (!any) status = plannedSets + plannedSteps ? "missed" : "none"; // nothing was planned to log
  else if (stepStop || lifts.some((l) => l.status === "stopped") || sessions.some((s) => s.back === "stop")) status = "stopped";
  // On a lifting day the lifts decide it (warm-up steps often go unticked);
  // on a steps-only day (runs, mobility) the steps do.
  else if (lifts.length ? lifts.every((l) => l.status === "done") : doneSteps === plannedSteps) status = "done";
  else status = "partial";
  return { status, planned_sets: plannedSets, done_sets: doneSets, planned_steps: plannedSteps, done_steps: doneSteps, lifts, extra };
}

/* ── plan refresh diff ── */

function describe(b, movements) {
  switch (b.type) {
    case "movement": {
      const m = movements.find((x) => x.id === b.id);
      const rx = prescription(b, m);
      return { name: m?.name || b.id, detail: `${rx.sets}×${rx.reps}${rx.kg != null ? ` @ ${rx.kg} kg` : ""}${rx.effort ? ` eff ${rx.effort}` : ""}${rx.rest ? ` rest ${fmt(rx.rest)}` : ""}` };
    }
    case "station": {
      const bits = [b.sets ? `${b.sets} sets` : "", b.m ?? b.metres ? `${b.m ?? b.metres} m` : "", b.reps ? `${b.reps} reps` : "", b.kg ? `${b.kg} kg` : "", b.secs ?? b.time ? fmt(b.secs ?? b.time) : ""];
      return { name: b.label || b.name || stationId(b), detail: bits.filter(Boolean).join(" · ") };
    }
    case "step": return { name: b.label || "Step", detail: [b.secs ? fmt(b.secs) : "", b.detail || ""].filter(Boolean).join(" · ") };
    case "interval": return { name: b.label || "Intervals", detail: `${b.rounds} × ${fmt(b.work)} / ${fmt(b.rest)}` };
    case "amrap": return { name: b.label || "AMRAP", detail: `${b.mins} min${Array.isArray(b.items) ? " · " + b.items.join(", ") : ""}` };
    case "note": return { name: "Coach note", detail: String(b.text || "") };
    default: return null; // unknown types are ignored here too
  }
}

/**
 * What changed between two expanded plans for dates in [from, to].
 * Blocks are matched by their stable bid. Returns [{ date, items: [string] }].
 */
export function diffPlans(oldP, newP, from, to, movements = []) {
  if (!oldP?.days || !newP?.days) return [];
  const dates = [...new Set([...Object.keys(oldP.days), ...Object.keys(newP.days)])].filter((d) => d >= from && d <= to).sort();
  const out = [];
  for (const d of dates) {
    const a = oldP.days[d], b = newP.days[d];
    const items = [];
    if (!a && b) items.push(`New session: ${b.title || "untitled"}`);
    else if (a && !b) items.push(`Removed: ${a.title || "session"}`);
    else {
      if ((a.title || "") !== (b.title || "")) items.push(`Title: ${a.title || "—"} → ${b.title || "—"}`);
      const mapOf = (day) => new Map((day.blocks || []).filter((x) => x && x.bid).map((x) => [x.bid, x]));
      const A = mapOf(a), B = mapOf(b);
      for (const [bid, nb] of B) {
        const nd = describe(nb, movements);
        if (!nd) continue;
        const ob = A.get(bid);
        if (!ob) { items.push(nb.type === "note" ? "Coach note added" : `Added ${nd.name}${nd.detail ? ` (${nd.detail})` : ""}`); continue; }
        const od = describe(ob, movements);
        if (od && od.detail !== nd.detail) items.push(nb.type === "note" ? "Coach note updated" : `${nd.name}: ${od.detail || "—"} → ${nd.detail || "—"}`);
      }
      for (const [bid, ob] of A) {
        if (B.has(bid)) continue;
        const od = describe(ob, movements);
        if (od) items.push(ob.type === "note" ? "Coach note removed" : `Removed ${od.name}`);
      }
      // A note's id comes from its text, so an edit reads as remove + add: pair them.
      for (;;) {
        const ai = items.indexOf("Coach note added"), ri = items.indexOf("Coach note removed");
        if (ai < 0 || ri < 0) break;
        items[ai] = "Coach note updated";
        items.splice(ri, 1);
      }
    }
    if (items.length) out.push({ date: d, items });
  }
  return out;
}

/* ── morning readiness ── */

/**
 * Readiness for one date, from data/readiness/YYYY-MM-DD.json as the coaching
 * chat writes it: { hrv_ms, hrv_7d_avg_ms, rhr_bpm, sleep_min, sleep_score,
 * verdict, headline, reasons[], checks{}, generated_at }. The chat applies
 * the plan's rules and sets the verdict; the app only shows it.
 * Returns null when there is no reading for that date.
 */
export function readinessView(rd) {
  if (!rd || typeof rd !== "object") return null;
  const n = (v) => (v === undefined || v === null || v === "" || isNaN(+v) ? null : +v);
  const c = rd.checks && typeof rd.checks === "object" ? rd.checks : {};
  const hrv = n(rd.hrv_ms), hrvAvg = n(rd.hrv_7d_avg_ms), rhr = n(rd.rhr_bpm), sleepMin = n(rd.sleep_min);
  const flags = {
    hrvLow: !!c.hrv_below_45 || (hrv != null && hrv < 45),
    rhrHigh: !!c.rhr_50_or_more || (rhr != null && rhr >= 50),
    sleepLow: !!(c.sleep_7d_mean_below_380 || c.any_night_below_300 || c.two_plus_nights_under_6h) || (sleepMin != null && sleepMin < 300),
  };
  const verdict = String(rd.verdict || "").toLowerCase();
  const tone = ["shorten", "rest", "stop"].includes(verdict) ? "bad" : verdict === "hold" || flags.hrvLow || flags.rhrHigh || flags.sleepLow ? "warn" : "ok";
  const at = typeof rd.generated_at === "string" && !isNaN(Date.parse(rd.generated_at))
    ? new Date(rd.generated_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "";
  return {
    hrv, hrvAvg, rhr, sleepMin, sleepScore: n(rd.sleep_score), verdict, at, tone, flags,
    headline: rd.headline ? String(rd.headline) : "",
    reasons: Array.isArray(rd.reasons) ? rd.reasons.map(String) : [],
    context: typeof rd.context === "string" ? rd.context : "",
  };
}
