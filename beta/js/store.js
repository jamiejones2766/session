/* localStorage access. Keys are shared with the original app at /session/
   (same origin) and with the food app, so they never change name or shape:
   new data only ever adds fields or adds keys. Nothing here wipes a key. */
import { newSession, hasContent } from "./session.js";
import { expandRoutines, mergeMovements } from "./plan.js";
import { initialLibrary } from "./lifts.js";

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


export const S = {
  blockState: null, seeded: false, history: [], rawPlan: null, plan: null, planMeta: null, cfg: null,
  session: null, remote: null, readiness: null, planChanges: null,
  timer: null, restBar: null, undo: null,
  ui: {
    tab: "today", selectedDate: null, showSettings: false, syncMsg: "", planOpen: false,
    openMove: null, editKg: {}, editReps: {}, editRpe: {}, rpeConfirmed: {}, editSym: {},
    editM: {}, editSecs: {},
    editing: null, keypad: null, grpOpen: {}, noteOpen: {}, noteEdit: null,
    timerMode: null, setupVals: { work: 180, rest: 60, rounds: 6, amrap: 14 },
    finishReport: null, liftDetail: null, logOpen: {}, stale: false, chartTip: {}, metric: "kg",
    logView: "sessions", picker: null,
  },
};

export function boot(today) {
  const cachedPlan = load(KEYS.plan, null);
  const init = initialLibrary(load(KEYS.blockState, null), !!cachedPlan);
  S.blockState = init.lib;
  S.seeded = init.seeded; // seed stand-in: shown, never saved
  if (!Array.isArray(S.blockState.movements)) S.blockState.movements = [];
  S.history = load(KEYS.history, []);
  S.planMeta = load(KEYS.planMeta, { at: null, ok: null, why: "" });
  S.cfg = load(KEYS.cfg, { owner: "jamiejones2766", repo: "session", token: "" });
  S.remote = load(KEYS.remote, { at: null, files: {} });
  S.readiness = load(KEYS.readiness, null);
  S.planChanges = load(KEYS.changes, null);
  if (!S.blockState.notes || typeof S.blockState.notes !== "object") S.blockState.notes = {};
  setPlan(cachedPlan, false);
  const live = load(KEYS.live, null);
  // Keep a live session with sets, or one where lifts were added today but not logged yet.
  S.session = hasContent(live) || (live && live.date === today && (live.unplanned || []).length) ? live : newSession(today);
  for (const k of ["sets", "rounds", "steps", "pauses"]) if (!Array.isArray(S.session[k])) S.session[k] = [];
  S.ui.selectedDate = today;
}

/** Install a plan (raw, as in the repo). Expands routines and merges movements. */
export function setPlan(raw, persist = true) {
  S.rawPlan = raw;
  S.plan = raw ? expandRoutines(raw) : null;
  if (raw && Array.isArray(raw.movements)) {
    // The seed list was only a stand-in until a plan arrived: drop it rather than merge it in.
    const r = mergeMovements(S.seeded ? [] : S.blockState.movements, raw.movements);
    if (S.seeded) { S.seeded = false; r.changed = true; }
    if (r.changed) { S.blockState.movements = r.movements; save(KEYS.blockState, S.blockState); }
  }
  if (persist && raw) save(KEYS.plan, raw);
}

export const saveLive = () => save(KEYS.live, S.session);
export const saveHistory = () => save(KEYS.history, S.history);
export const saveLibrary = () => { S.seeded = false; return save(KEYS.blockState, S.blockState); };
export const findMove = (id) => S.blockState.movements.find((x) => x.id === id);
