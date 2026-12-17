/* The live session and the finished-session record.
   Shape is the data/sessions contract: date, sets, rounds, steps, pauses,
   rpe, back, notes, finished, synced. Everything added here is optional. */
import { localISO, fmt } from "./util.js";

export const DEBOUNCE_MS = 3000;

export const newSession = (date = localISO()) => ({ date, sets: [], rounds: [], steps: [], pauses: [], rpe: null, back: null, notes: "" });

export const hasContent = (s) => !!(s && ((s.sets || []).length || (s.rounds || []).length || (s.steps || []).length));

/** A restored live session from another day needs a decision, never a silent carry-on. */
export const isStale = (s, today = localISO()) => hasContent(s) && s.date && s.date < today;

/** Re-date an empty session to today so the first set lands on the right day. */
export function ensureToday(s, today = localISO()) {
  if (!hasContent(s) && s.date !== today) s.date = today;
  return s;
}

/**
 * Append a set unless the same movement was logged in the last DEBOUNCE_MS
 * (the 15 Dec double-tap problem). Returns { ok, set } or { ok:false, why }.
 */
export function addSet(s, entry, now = Date.now()) {
  const last = [...s.sets].reverse().find((x) => x.id === entry.id);
  if (last && now - last.t < DEBOUNCE_MS) return { ok: false, why: "dup" };
  const set = { ...entry, t: now };
  s.sets.push(set);
  return { ok: true, set };
}

export function editSet(s, i, patch) {
  const x = s.sets[i];
  if (!x) return false;
  Object.assign(x, patch, { edited: true });
  return true;
}
export function deleteSet(s, i) {
  if (!s.sets[i]) return null;
  return s.sets.splice(i, 1)[0];
}
export function removeSetByT(s, t) {
  const i = s.sets.findIndex((x) => x.t === t);
  return i >= 0 ? s.sets.splice(i, 1)[0] : null;
}

/** Steps match on block_id; sessions from the old app only have key = date:index. */
export function findStep(s, date, bid, index) {
  return s.steps.find((x) => (x.block_id ? x.block_id === bid && x.key.startsWith(date + ":") : x.key === `${date}:${index}`));
}
export function toggleStep(s, date, block, index, now = Date.now()) {
  const st = findStep(s, date, block.bid, index);
  if (st) { s.steps.splice(s.steps.indexOf(st), 1); return null; }
  const rec = { key: `${date}:${index}`, label: block.label, spinal: !!block.spinal, rpe: null, sym: null, t: now, block_id: block.bid, ...(block.secs ? { secs: +block.secs } : {}) };
  s.steps.push(rec);
  return rec;
}
export function markStepDone(s, date, block, index, now = Date.now()) {
  if (findStep(s, date, block.bid, index)) return;
  toggleStep(s, date, block, index, now);
}

/** Session duration in minutes for the food app: first activity to finish, else timed step seconds. */
export function sessionMinutes(done) {
  const stepSecs = (done.steps || []).reduce((a, x) => a + (+x.secs || 0), 0);
  const ts = [...(done.sets || []), ...(done.steps || [])].map((x) => x.t).filter((t) => t > 0);
  const end = typeof done.finished === "string" ? Date.parse(done.finished) : NaN;
  if (ts.length && isFinite(end)) {
    const span = (end - Math.min(...ts)) / 1000;
    if (span > 0 && span < 4 * 3600) return Math.max(1, Math.round(Math.max(span, stepSecs) / 60));
  }
  return stepSecs ? Math.round(stepSecs / 60) : null;
}

const extras = (s) => {
  const bits = [];
  if (s.m) bits.push(`${s.m} m`);
  if (s.secs) bits.push(fmt(s.secs));
  return bits.length ? " · " + bits.join(" · ") : "";
};

/** The plain-text report. Layout is a contract; new detail only ever appends. */
export function buildReport(d) {
  return [
    `SESSION REPORT — ${d.date}`,
    `Session RPE: ${d.rpe} · Back: ${d.back}`,
    d.steps?.length ? "Steps:" : null,
    ...(d.steps || []).map((s2) => `  ✓ ${s2.label}${s2.rpe ? ` @ eff ${s2.rpe}` : ""}${s2.sym != null ? ` sym ${s2.sym}` : ""}${s2.spinal ? " ▲" : ""}`),
    d.sets.length ? "Sets:" : "Sets logged: none",
    ...d.sets.map((s) => `  ${s.name}: ${s.kg}kg × ${s.reps}${s.rpe ? ` @ eff ${s.rpe}` : ""}${s.sym != null ? ` sym ${s.sym}` : ""}${s.spinal ? " ▲" : ""}${extras(s)}`),
    d.rounds.length ? `AMRAP rounds: ${d.rounds.map((r) => `R${r.n}@${fmt(r.at)}`).join(", ")}` : null,
    d.pauses?.length ? `Pauses: ${d.pauses.map((p) => `${p.label} — ${p.totalS}s total (${p.entries.length} pause${p.entries.length > 1 ? "s" : ""})`).join("; ")}` : null,
    d.notes ? `Notes: ${d.notes}` : null,
  ].filter(Boolean).join("\n");
}

/** Unique, sortable repo path. Seconds + a random suffix: two saves in one minute never collide. */
export function sessionPath(finishedDate, rand = Math.random().toString(36).slice(2, 6)) {
  const p = (n) => String(n).padStart(2, "0");
  const d = finishedDate;
  return `data/sessions/${localISO(d)}-${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}-${rand}.json`;
}
/** The name the old app would have used (UTC, to the minute), for entries saved before the upgrade. */
export const legacyPath = (finishedISO) => `data/sessions/${String(finishedISO).replace(/[:T]/g, "-").slice(0, 16)}.json`;
