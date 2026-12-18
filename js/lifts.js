/* The lift library: what's on the phone, what the plan lists, what was logged.
   Pure helpers. Lifts are never deleted: past session files use their ids. */
import { addDays } from "./util.js";

/** Used ONLY when the phone has no stored lifts and no plan has ever loaded. Never saved as-is. */
export const SEED = [
  { id: "beltsquat", name: "Belt Squat", kg: 80, reps: 8, sets: 2, spinal: false },
  { id: "revlunge", name: "BB Reverse Lunge", kg: 45, reps: 6, sets: 2, spinal: true },
  { id: "rdl", name: "BB Romanian Deadlift", kg: 60, reps: 6, sets: 2, spinal: true },
  { id: "pullup", name: "Weighted Pull Up", kg: 3.8, reps: 6, sets: 2, spinal: false },
  { id: "press", name: "BB Shoulder Press", kg: 30, reps: 6, sets: 2, spinal: false },
  { id: "sledpush", name: "Sled Push (per 12.5m)", kg: 152, reps: 1, sets: 2, spinal: false },
  { id: "sledpull", name: "Sled Pull (per 12.5m)", kg: 103, reps: 1, sets: 2, spinal: true },
  { id: "wallball", name: "Wall Ball", kg: 6, reps: 12, sets: 2, spinal: false },
  { id: "kbcarry", name: "KB Farmers Carry (per 25m)", kg: 24, reps: 1, sets: 2, spinal: true },
  { id: "sblunge", name: "Sandbag Lunge (per 10m)", kg: 20, reps: 1, sets: 2, spinal: true },
];

/**
 * The library to start from. Stored lifts always win. With nothing stored, a
 * cached plan supplies the lifts (merged in later), so start empty; only with
 * no plan either does the seed list stand in, flagged so it is never persisted.
 */
export function initialLibrary(stored, hasPlan) {
  const base = stored && typeof stored === "object" ? { ...stored } : {};
  if (Array.isArray(base.movements) && base.movements.length) return { lib: base, seeded: false };
  if (hasPlan) return { lib: { ...base, movements: [] }, seeded: false };
  return { lib: { ...base, movements: SEED.map((m) => ({ ...m })) }, seeded: true };
}

/**
 * Lifts for the "+ Add lift" picker, in three groups:
 * plan: plan.movements in plan order; recent: anything else logged in the
 * last `days` days, newest first; rest: everything else, by name.
 */
export function liftCatalog({ library = [], planIds = [], sessions = [], today, days = 42 }) {
  const byId = new Map(library.map((m) => [m.id, m]));
  const used = new Set();
  const take = (id) => { if (used.has(id) || !byId.has(id)) return null; used.add(id); return byId.get(id); };
  const plan = planIds.map(take).filter(Boolean);
  const from = addDays(today, -days);
  const recent = [];
  for (const h of [...sessions].sort((a, b) => (b.date || "").localeCompare(a.date || ""))) {
    if ((h.date || "") < from) continue;
    for (const s of h.sets || []) { const m = take(s.id); if (m) recent.push(m); }
  }
  const rest = library.filter((m) => !used.has(m.id)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return { plan, recent, rest };
}

/** A new, unused id from a lift name: "Cable Fly" -> "cablefly", then "cablefly2"… */
export function newLiftId(name, existingIds) {
  const taken = new Set(existingIds);
  const base = String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 24) || "lift";
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(base + n)) n++;
  return base + n;
}

/** Every lift with logged sets, most recently logged first: [{ id, name, last, sessions }]. */
export function liftsWithHistory(sessions) {
  const out = new Map();
  for (const h of [...sessions].sort((a, b) => (b.date || "").localeCompare(a.date || ""))) {
    const seen = new Set();
    for (const s of h.sets || []) {
      if (!s || !s.id) continue;
      if (!out.has(s.id)) out.set(s.id, { id: s.id, name: s.name || s.id, last: h.date, sessions: 0 });
      if (!seen.has(s.id)) { seen.add(s.id); out.get(s.id).sessions++; }
    }
  }
  return [...out.values()];
}
