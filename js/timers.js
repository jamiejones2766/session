/* Timer engine. One 250 ms tick drives both the full-screen timer and the
   sticky rest bar. A tick only rewrites the clock text; the app re-renders
   only when a phase changes. */
import { S } from "./store.js";
import { markStepDone } from "./session.js";
import { beep, triple, lockScreen, unlockScreen, buzz } from "./fx.js";
import { fmt } from "./util.js";

export const COUNTDOWN_S = 15;
export const TRANSITION_S = 15;
let tickId = null;
const render = () => S.render();

/** AMRAP elapsed seconds with pauses removed (splits used to include them). */
export const amrapElapsed = (t, now) => Math.max(0, Math.round((now - t.startedAt - (t.pauseMs || 0) - (t.paused ? now - t.pausedAt : 0)) / 1000));

function ensureTick() {
  if (tickId) return;
  tickId = setInterval(onTick, 250);
}
function maybeStopTick() {
  if (!S.timer && !S.restBar && tickId) { clearInterval(tickId); tickId = null; }
}
const base = (extra) => ({ phase: "countdown", endAt: Date.now() + COUNTDOWN_S * 1000, left: COUNTDOWN_S, paused: false, pauseTotal: 0, pauseMs: 0, pauseLog: [], ...extra });

export function startInterval(workS, restS, rounds) {
  S.ui.tab = "timers"; S.ui.timerMode = "interval";
  S.timer = base({ kind: "interval", workS, restS, rounds, round: 1 });
  lockScreen(); beep(880, 200); ensureTick(); render();
}
export function startAmrap(mins) {
  S.ui.tab = "timers"; S.ui.timerMode = "amrap";
  S.timer = base({ kind: "amrap", mins, count: 0 });
  lockScreen(); beep(880, 200); ensureTick(); render();
}
/** chain = [{ block, index }]: copies, so a plan refresh mid-chain can't re-point it. */
export function startStepChain(date, chain) {
  if (!chain.length) return;
  S.ui.tab = "timers"; S.ui.timerMode = "stepchain";
  S.timer = base({ kind: "stepchain", dayKey: date, chain, pos: 0 });
  lockScreen(); beep(880, 200); ensureTick(); render();
}
export function startRest(s) {
  S.ui.tab = "timers"; S.ui.timerMode = "rest";
  S.timer = { kind: "rest", phase: "run", endAt: Date.now() + s * 1000, left: s, total: s };
  lockScreen(); ensureTick(); render();
}

/* ── sticky rest bar (TODAY, after LOG SET) ── */
export function startRestBar(secs, label) {
  S.restBar = { endAt: Date.now() + secs * 1000, total: secs, left: secs, label, warned: false };
  ensureTick();
}
export function addRest(s) {
  const rb = S.restBar;
  if (!rb) return;
  rb.endAt += s * 1000;
  rb.total += s;
  rb.left = Math.max(0, (rb.endAt - Date.now()) / 1000);
  rb.warned = false;
}
export function skipRest() { S.restBar = null; maybeStopTick(); render(); }

export function pauseTimer() {
  const t = S.timer;
  if (!t || t.phase === "done" || t.kind === "rest") return;
  const now = Date.now();
  if (t.paused) {
    const ms = now - t.pausedAt;
    t.endAt += ms;
    t.pauseMs += ms;
    t.pauseTotal += Math.round(ms / 1000);
    t.pauseLog.push({ atPhase: t.phase, durS: Math.round(ms / 1000) });
    t.paused = false; t.pausedAt = null;
    beep(1100, 150);
  } else {
    t.paused = true; t.pausedAt = now;
    beep(440, 150);
  }
  render();
}
export function amrapRound() {
  const t = S.timer;
  if (!t || t.kind !== "amrap" || t.phase !== "run" || t.paused) return;
  t.count++;
  S.session.rounds.push({ n: t.count, at: amrapElapsed(t, Date.now()) });
  beep(1100, 120); buzz(20); render();
}
export function exitTimer() {
  const t = S.timer;
  if (t && t.pauseLog && t.pauseLog.length) {
    const label = t.kind === "stepchain" ? "step sequence" : t.kind === "interval" ? "interval session" : t.kind === "amrap" ? "AMRAP" : "timer";
    S.session.pauses.push({ label, at: new Date().toISOString(), entries: t.pauseLog, totalS: t.pauseTotal, completed: t.phase === "done" });
  }
  S.timer = null; S.ui.timerMode = null; unlockScreen(); maybeStopTick(); render();
}

function enterStepWork(t, now) {
  const b = t.chain[t.pos].block;
  t.phase = "work"; t.endAt = now + b.secs * 1000; t.left = b.secs; t.warned = false;
}
function finish(t) { t.phase = "done"; triple(); unlockScreen(); }

function onTick() {
  const now = Date.now();
  let changed = false;
  const rb = S.restBar;
  if (rb) {
    rb.left = Math.max(0, (rb.endAt - now) / 1000);
    if (rb.left <= 3.2 && rb.left > 0 && !rb.warned) { beep(660, 120); rb.warned = true; }
    if (rb.left <= 0) { triple(); S.restBar = null; changed = true; }
  }
  const t = S.timer;
  if (t && !t.paused && t.phase !== "done") {
    const left = Math.max(0, (t.endAt - now) / 1000);
    t.left = left;
    if (left <= 3.2 && left > 2.8 && !t.warned) { beep(660, 120); t.warned = true; }
    if (left > 3.2) t.warned = false;
    if (left <= 0) {
      changed = true;
      if (t.kind === "interval") {
        if (t.phase === "countdown") { beep(1320, 300); t.phase = "work"; t.endAt = now + t.workS * 1000; }
        else if (t.phase === "work") {
          if (t.round >= t.rounds) finish(t);
          else { triple(); t.phase = "rest"; t.endAt = now + t.restS * 1000; }
        } else { beep(1320, 400); t.round++; t.phase = "work"; t.endAt = now + t.workS * 1000; }
      } else if (t.kind === "amrap") {
        if (t.phase === "countdown") { beep(1320, 300); t.phase = "run"; t.startedAt = now; t.pauseMs = 0; t.endAt = now + t.mins * 60000; }
        else finish(t);
      } else if (t.kind === "stepchain") {
        if (t.phase === "countdown") { beep(1320, 300); enterStepWork(t, now); }
        else if (t.phase === "work") {
          const c = t.chain[t.pos];
          markStepDone(S.session, t.dayKey, c.block, c.index);
          t.pos++;
          if (t.pos >= t.chain.length) finish(t);
          else { triple(); t.phase = "transition"; t.endAt = now + TRANSITION_S * 1000; }
        } else { beep(1320, 400); enterStepWork(t, now); }
      } else { triple(); S.timer = null; S.ui.timerMode = null; unlockScreen(); }
    }
  }
  if (changed) { maybeStopTick(); render(); } else updateClocks();
}

/** Length in seconds of the timer's current phase, for the progress ring. */
export function phaseLen(t) {
  if (!t) return 1;
  if (t.phase === "countdown") return COUNTDOWN_S;
  if (t.phase === "transition") return TRANSITION_S;
  if (t.kind === "interval") return t.phase === "rest" ? t.restS : t.workS;
  if (t.kind === "amrap") return t.mins * 60;
  if (t.kind === "stepchain") return +t.chain[t.pos]?.block.secs || 1;
  return t.total || 1;
}
export const RING_C = 2 * Math.PI * 108; // circumference of the ring (r = 108)
export const ringOffset = (t) => (t.phase === "done" ? 0 : RING_C * (1 - Math.max(0, Math.min(1, t.left / phaseLen(t)))));

/** Rewrite only the clock text nodes. */
export function updateClocks() {
  const t = S.timer;
  const c = document.getElementById("clock");
  if (c && t) c.textContent = t.phase === "done" ? "✓" : fmt(Math.ceil(t.left));
  const ring = document.getElementById("ring");
  if (ring && t) ring.setAttribute("stroke-dashoffset", ringOffset(t).toFixed(1));
  const rb = S.restBar;
  const rc = document.getElementById("restclock");
  if (rc && rb) rc.textContent = fmt(Math.ceil(rb.left));
  const rf = document.getElementById("restfill");
  if (rf && rb) rf.style.width = `${Math.max(0, Math.min(100, (rb.left / rb.total) * 100))}%`;
}
