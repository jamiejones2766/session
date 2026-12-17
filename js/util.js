/* Small pure helpers shared by every module. No DOM, no state. */

/** Local calendar date as YYYY-MM-DD. Never use toISOString() for dates: it is UTC. */
export function localISO(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
/** Parse YYYY-MM-DD at local noon, so DST shifts never move it to another day. */
export const parseISO = (iso) => new Date(iso + "T12:00:00");
export function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return localISO(d);
}
export const mondayOf = (iso) => addDays(iso, -((parseISO(iso).getDay() + 6) % 7));
export const daysBetween = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 86400000);

/** "2026-12-17-18-41-07" in local time, for unique session filenames. */
export function localStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${localISO(d)}-${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

export const fmt = (s) => {
  s = Math.max(0, Math.floor(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const uid = () => Math.random().toString(36).slice(2, 6) + Date.now().toString(36).slice(-4);
export const round2 = (n) => Math.round(n * 100) / 100;

/** Default kg increment: per-movement step from the plan, else 0.5 below 10 kg, else 2.5. */
export const kgStep = (m, kg) => (m && +m.step) || ((kg ?? m?.kg ?? 0) < 10 ? 0.5 : 2.5);

/** Epley estimated 1RM. Single reps return the load itself. */
export const e1rm = (kg, reps) => (!kg || !reps ? 0 : reps === 1 ? kg : round2(kg * (1 + reps / 30)));

export const effClass = (n) => (n >= 9 ? "sel-hi" : n >= 7 ? "sel-mid" : "sel-lo");
export const symClass = (n) => (n >= 3 ? "sel-hi" : n >= 2 ? "sel-mid" : "sel-lo");
