/* localStorage access. Keys are shared with the original app at /session/
   (same origin) and with the food app, so they never change name or shape:
   new data only ever adds fields or adds keys. Nothing here wipes a key. */
import { newSession, hasContent } from "./session.js";
import { expandRoutines, mergeMovements } from "./plan.js";

export const KEYS = {
  blockState: "jj-block-state",
  history: "jj-sessions",
  plan: "jj-plan",
  planMeta: "jj-plan-meta",
  cfg: "jj-sync-cfg",
  live: "jj-session-live",
  fuel: "jj.fuel.session",
  // added by v3 (unknown to the old app, which ignores them)
  remote: "jj-remote-sessions",
  discarded: "jj-session-discarded",
  readiness: "jj-readiness",
  changes: "jj-plan-changes",
};

export const load = (k, fb) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } };
export const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

/** The library the app shipped with, used only if the phone has nothing stored. */
const SEED = {
  movements: [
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
  ],
};

export const S = {
  blockState: null, history: [], rawPlan: null, plan: null, planMeta: null, cfg: null,
  session: null, remote: null, readiness: null, planChanges: null,
  timer: null, restBar: null, undo: null,
  ui: {
    tab: "today", selectedDate: null, showSettings: false, syncMsg: "", planOpen: false,
    openMove: null, editKg: {}, editReps: {}, editRpe: {}, rpeConfirmed: {}, editSym: {},
    editM: {}, editSecs: {},
    editing: null, keypad: null, grpOpen: {}, noteOpen: {}, noteEdit: null,
    timerMode: null, setupVals: { work: 180, rest: 60, rounds: 6, amrap: 14 },
    finishReport: null, liftDetail: null, logOpen: {}, stale: false, chartTip: {}, metric: "kg",
  },
};

export function boot(today) {
  S.blockState = load(KEYS.blockState, null) || JSON.parse(JSON.stringify(SEED));
  if (!Array.isArray(S.blockState.movements)) S.blockState.movements = [];
  S.history = load(KEYS.history, []);
  S.planMeta = load(KEYS.planMeta, { at: null, ok: null, why: "" });
  S.cfg = load(KEYS.cfg, { owner: "jamiejones2766", repo: "session", token: "" });
  S.remote = load(KEYS.remote, { at: null, files: {} });
  S.readiness = load(KEYS.readiness, null);
  S.planChanges = load(KEYS.changes, null);
  if (!S.blockState.notes || typeof S.blockState.notes !== "object") S.blockState.notes = {};
  setPlan(load(KEYS.plan, null), false);
  const live = load(KEYS.live, null);
  S.session = hasContent(live) ? live : newSession(today);
  for (const k of ["sets", "rounds", "steps", "pauses"]) if (!Array.isArray(S.session[k])) S.session[k] = [];
  S.ui.selectedDate = today;
}

/** Install a plan (raw, as in the repo). Expands routines and merges movements. */
export function setPlan(raw, persist = true) {
  S.rawPlan = raw;
  S.plan = raw ? expandRoutines(raw) : null;
  if (raw && Array.isArray(raw.movements)) {
    const r = mergeMovements(S.blockState.movements, raw.movements);
    if (r.changed) { S.blockState.movements = r.movements; save(KEYS.blockState, S.blockState); }
  }
  if (persist && raw) save(KEYS.plan, raw);
}

export const saveLive = () => save(KEYS.live, S.session);
export const saveHistory = () => save(KEYS.history, S.history);
export const saveLibrary = () => save(KEYS.blockState, S.blockState);
export const findMove = (id) => S.blockState.movements.find((x) => x.id === id);
