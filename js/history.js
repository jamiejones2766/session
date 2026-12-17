/* Read-only analysis over finished sessions (local history + repo copies). */
import { e1rm, kgStep, round2, addDays, localISO } from "./util.js";

/** Stable identity for a finished session, used to dedupe local vs repo copies. */
export const sessionKey = (h) => (typeof h.finished === "string" ? h.finished : h.file || `${h.date}:${(h.sets || [])[0]?.t || 0}`);

/**
 * Combine local history with repo copies. For a session that is already
 * synced, the repo copy wins (it may have been cleaned up by hand there);
 * unsynced local sessions always win. Newest first.
 */
export function mergeHistory(local, remote) {
  const remoteByKey = new Map((remote || []).map((h) => [sessionKey(h), h]));
  const seen = new Set();
  const out = [];
  for (const h of local || []) {
    const k = sessionKey(h);
    if (seen.has(k)) continue;
    seen.add(k);
    const r = h.synced ? remoteByKey.get(k) : null;
    out.push(r ? { ...r, synced: true, fromRepo: true } : h);
  }
  for (const h of remote || []) { const k = sessionKey(h); if (!seen.has(k)) { seen.add(k); out.push({ ...h, fromRepo: true }); } }
  const ts = (h) => (typeof h.finished === "string" ? Date.parse(h.finished) : Math.max(0, ...(h.sets || []).map((s) => s.t || 0)));
  return out.sort((a, b) => (b.date || "").localeCompare(a.date || "") || ts(b) - ts(a));
}

/** Every session that logged this lift, newest first: [{ date, sets }]. */
export function liftHistory(all, id) {
  const out = [];
  for (const h of all) {
    const sets = (h.sets || []).filter((s) => s.id === id);
    if (sets.length) out.push({ date: h.date, sets, fromRepo: !!h.fromRepo });
  }
  return out;
}

export function topSet(sets) {
  let best = null;
  for (const s of sets) if (!best || s.kg > best.kg || (s.kg === best.kg && s.reps > best.reps)) best = s;
  return best;
}
export const bestE1rm = (sets) => Math.max(0, ...sets.map((s) => e1rm(s.kg, s.reps)));

/**
 * Next-weight suggestion, the plan's rule: add one step when every set last
 * session was effort 6 or below with symptom 0; otherwise repeat the weight.
 */
export function suggestNext(lastSets, m) {
  if (!lastSets || !lastSets.length) return null;
  const top = topSet(lastSets);
  const step = kgStep(m, top.kg);
  const unrated = lastSets.some((s) => s.rpe == null);
  const easy = !unrated && lastSets.every((s) => s.rpe <= 6 && (s.sym == null ? !m?.spinal : s.sym === 0));
  if (easy) return { kg: round2(top.kg + step), why: `all sets eff ≤6${m?.spinal ? ", sym 0" : ""} → +${step}` };
  return { kg: top.kg, why: unrated ? "effort not logged last time → repeat" : "repeat until every set is eff ≤6" };
}

/** "3 × 8 @ 22 kg (eff 6/7/7)" style one-liner of a session's sets. */
export function describeSets(sets) {
  if (!sets.length) return "";
  const sameKg = sets.every((s) => s.kg === sets[0].kg);
  const sameReps = sets.every((s) => s.reps === sets[0].reps);
  const effs = sets.map((s) => s.rpe ?? "–").join("/");
  const body = sameKg && sameReps ? `${sets.length} × ${sets[0].reps} @ ${sets[0].kg} kg` : sets.map((s) => `${s.kg}×${s.reps}`).join(", ");
  return `${body} · eff ${effs}`;
}

/** Max symptom per session across spinal sets and steps, for the last `days` days. */
export function symptomTrend(all, days = 30, today = localISO()) {
  const from = addDays(today, -days);
  const pts = [];
  for (const h of all) {
    if (!h.date || h.date < from) continue;
    const syms = [...(h.sets || []), ...(h.steps || [])].filter((x) => x.spinal && x.sym != null).map((x) => +x.sym);
    if (syms.length) pts.push({ date: h.date, y: Math.max(...syms), n: syms.length });
  }
  // One point per date: the worst session that day.
  const byDate = {};
  for (const p of pts) if (!byDate[p.date] || p.y > byDate[p.date].y) byDate[p.date] = p;
  return Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date));
}
