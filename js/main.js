/* SESSION v3 — boot, actions, render. */
import { S, KEYS, boot, save, load, saveLive, saveHistory, saveLibrary, findMove } from "./store.js";
import { localISO, round2, fmt } from "./util.js";
import { newSession, isStale, ensureToday, addSet, editSet, deleteSet, removeSetByT, findStep, toggleStep, buildReport, sessionPath, sessionMinutes } from "./session.js";
import { fetchPlan, pushSession, syncUnsent, pullRemoteSessions } from "./sync.js";
import * as T from "./timers.js";
import { toast, buzz, clearToast } from "./fx.js";
import { planCheck } from "./insights.js";
import { specFor, findBlock, current } from "./specs.js";
import { vToday, vTimers, vFinish, vLog, restBar, keypad, liftPicker } from "./views.js";
import { newLiftId } from "./lifts.js";

const u = () => S.ui;
const num = (v) => (v === undefined || v === "" ? undefined : +v);
const STORE = { kg: "editKg", reps: "editReps", m: "editM", secs: "editSecs" };

function dayBlock(d) {
  // Resolve by stable id first, index as fallback (index may have shifted after a plan refresh).
  const f = d.bid ? findBlock(u().selectedDate, d.bid) : null;
  if (f) return f;
  const i = +d.i;
  const b = S.plan?.days?.[u().selectedDate]?.blocks?.[i];
  return b ? { block: b, index: i } : null;
}

function publishFuel(done) {
  try {
    const planned = S.plan?.days?.[done.date];
    localStorage.setItem(KEYS.fuel, JSON.stringify({ date: done.date, title: planned?.title || "Session", rpe: done.rpe || null, mins: sessionMinutes(done), back: done.back || null, at: Date.now() }));
  } catch (e) { /* the bridge is a nicety; never block a save on it */ }
}

/** Put a lift on today's session. A lift already in today's plan just opens its planned card. */
function addToToday(id) {
  const today = localISO();
  u().picker = null;
  u().selectedDate = today;
  u().tab = "today";
  const planned = (S.plan?.days?.[today]?.blocks || []).find((b) => b && b.type === "movement" && b.id === id);
  if (planned) { u().openMove = id; u().scrollTo = "card-" + (planned.bid || id); toast("Already in today's plan"); return; }
  ensureToday(S.session);
  if (S.session.date !== today) { toast("Finish or save the earlier session first"); return; }
  S.session.unplanned = S.session.unplanned || [];
  if (!S.session.unplanned.includes(id)) S.session.unplanned.push(id);
  u().openMove = "u:" + id;
  u().scrollTo = "card-u-" + id;
}

const A = {
  noop() {},
  tab(d) { u().tab = d.t === "lift" ? "log" : d.t; u().showSettings = false; u().liftDetail = null; window.scrollTo(0, 0); },
  settings() { u().showSettings = !u().showSettings; },
  refreshPlan() { fetchPlan().then((r) => { toast(r.ok ? "Plan updated" : S.planMeta.at ? `Plan not refreshed (${r.why}) — showing last pull` : `No plan found (${r.why})`); render(); }); },
  togglePlan() { u().planOpen = !u().planOpen; },
  pickDay(d) { u().selectedDate = d.d; },
  toggleGrp(d) { const k = u().selectedDate + ":" + d.g; u().grpOpen[k] = !u().grpOpen[k]; },
  noteToggle(d) { const k = u().selectedDate + d.bid; u().noteOpen[k] = !u().noteOpen[k]; },
  jump(d) { u().openMove = d.id; u().scrollTo = "card-" + (d.bid || d.id); },
  dismissChanges() { S.planChanges = null; save(KEYS.changes, null); },
  noteEdit(d) { u().noteEdit = d.id; u().focusNote = true; },
  noteDone() { u().noteEdit = null; },

  /* logger */
  open(d) { const k = d.u ? "u:" + d.id : d.id; u().openMove = u().openMove === k ? null : k; u().editing = null; },
  bump(d) {
    const spec = specFor(d.id, d.bid);
    if (!spec) return;
    const cur = current(spec);
    const store = u()[STORE[d.f]];
    store[d.id] = Math.max(0, round2((cur[d.f] ?? 0) + +d.d));
  },
  keypad(d) {
    if (d.edit) { u().keypad = { f: d.f, edit: true, buf: "", label: { kg: "kg", reps: "reps", m: "metres", secs: "time (m:ss)" }[d.f] }; return; }
    if (d.lib) { u().keypad = { f: "kg", lib: d.lib, buf: "", label: "working kg" }; return; }
    u().keypad = { f: d.f, id: d.id, bid: d.bid, buf: "", label: { kg: "kg", reps: "reps", m: "metres", secs: "time (m:ss)" }[d.f] };
  },
  kp(d) {
    const k = u().keypad;
    if (d.k === "⌫") k.buf = k.buf.slice(0, -1);
    else if (d.k === "." && k.buf.includes(".")) return;
    else if (k.buf.length < 6) k.buf += d.k;
  },
  kpCancel() { u().keypad = null; },
  kpOk() {
    const k = u().keypad;
    u().keypad = null;
    if (!k.buf) return;
    let v;
    if (k.f === "secs") { const s = k.buf.padStart(3, "0"); v = +s.slice(0, -2) * 60 + +s.slice(-2); }
    else v = parseFloat(k.buf);
    if (!isFinite(v) || v < 0) return;
    v = k.f === "kg" ? round2(v) : Math.round(v);
    if (k.lib) { const m = findMove(k.lib); if (m) { m.kg = v; saveLibrary(); } }
    else if (k.edit) { if (u().editing) u().editing[k.f] = v; }
    else u()[STORE[k.f]][k.id] = v;
  },
  rpe(d) { u().editRpe[d.id] = +d.n; u().rpeConfirmed[d.id] = true; },
  sym(d) { u().editSym[d.id] = +d.n; },
  useKg(d) { u().editKg[d.id] = +d.kg; toast(`Set to ${d.kg} kg`); },
  logSet(d) {
    const spec = specFor(d.id, d.bid);
    if (!spec) return;
    const cur = current(spec);
    if (spec.spinal && (cur.rpe == null || !cur.confirmed || cur.sym == null)) { toast("Spinal lift: effort and symptom both needed"); return; }
    ensureToday(S.session);
    const entry = { id: spec.id, name: spec.name, kg: cur.kg, reps: cur.reps ?? 1, rpe: cur.rpe, sym: spec.spinal ? cur.sym : null, spinal: spec.spinal };
    if (cur.rpe != null && !cur.confirmed) entry.rpe_carried = true;
    if (spec.station) Object.assign(entry, { kind: "station", ...(cur.m != null ? { m: cur.m } : {}), ...(cur.secs != null ? { secs: cur.secs } : {}) });
    if (spec.bid) entry.block_id = spec.bid;
    if (d.u) entry.unplanned = true; // added with "+ Add lift": an extra, never a planned set
    const r = addSet(S.session, entry);
    if (!r.ok) { toast("Double tap ignored — already logged", S.undo != null ? { label: "UNDO", act: "undoSet" } : null); return; }
    if (spec.lib && cur.kg !== spec.lib.kg) { spec.lib.kg = cur.kg; saveLibrary(); }
    // Symptom is a fresh answer every set. Effort stays only as a dashed, unconfirmed suggestion.
    delete u().editSym[spec.id];
    u().rpeConfirmed[spec.id] = false;
    S.undo = r.set.t;
    buzz(25);
    toast(`${spec.name.replace(/\s*\(.*\)$/, "")} — ${cur.kg} kg${cur.reps != null ? ` × ${cur.reps}` : ""} logged`, { label: "UNDO", act: "undoSet" });
    T.startRestBar(+d.rest || 90, spec.name);
  },
  undoSet() {
    if (S.undo == null) return;
    const s = removeSetByT(S.session, S.undo);
    S.undo = null;
    clearToast();
    if (s) { toast("Set removed"); T.skipRest(); }
  },
  liftDetail(d) { u().liftDetail = d.id; u().tab = "log"; u().logView = "lift"; u().chartTip.lift = undefined; u().noteEdit = null; window.scrollTo(0, 0); },
  /* "+ Add lift" on TODAY */
  pickerOpen() { u().picker = { q: "", showAll: false, creating: false, newName: "", newStep: 2.5, newSpinal: false }; },
  pickerClose() { u().picker = null; },
  pickAll() { u().picker.showAll = true; },
  pickNew() { Object.assign(u().picker, { creating: true, newName: u().picker.q || "" }); },
  pickBack() { u().picker.creating = false; },
  pickStep(d) { u().picker.newStep = +d.v; },
  pickSpinal(d) { u().picker.newSpinal = d.v === "1"; },
  pickLift(d) { addToToday(d.id); },
  createLift() {
    const p = u().picker;
    const name = (p.newName || "").trim();
    if (!name) { toast("Give the lift a name"); return; }
    const id = newLiftId(name, S.blockState.movements.map((m) => m.id));
    S.blockState.movements.push({ id, name, kg: 0, reps: 8, sets: 3, spinal: p.newSpinal, step: p.newStep, added: localISO() });
    saveLibrary();
    addToToday(id);
  },
  removeAdded(d) {
    const s = S.session;
    if (s.sets.some((x) => x.id === d.id && x.unplanned)) return; // logged sets keep it on the session
    s.unplanned = (s.unplanned || []).filter((x) => x !== d.id);
    if (u().openMove === "u:" + d.id) u().openMove = null;
  },
  logView(d) { u().logView = d.v; u().liftDetail = null; },
  libBump(d) { const m = findMove(d.id); if (!m) return; m.kg = Math.max(0, round2(m.kg + +d.d)); saveLibrary(); },
  liftBack() { u().liftDetail = null; },
  metric(d) { u().metric = d.m; u().chartTip.lift = undefined; },
  chartTip(d) { u().chartTip[d.chart] = +d.i; },

  /* edit / delete a logged set */
  editSet(d) {
    const s = S.session.sets.find((x) => x.t === +d.t);
    if (!s) return;
    u().editing = { t: s.t, kg: s.kg, reps: s.reps, rpe: s.rpe, sym: s.sym, spinal: s.spinal, m: s.m ?? null, secs: s.secs ?? null };
    u().openMove = s.unplanned ? "u:" + s.id : s.id;
  },
  editBump(d) {
    const e = u().editing;
    if (!e) return;
    e[d.f] = Math.max(0, round2((e[d.f] ?? 0) + +d.d));
  },
  editRpe(d) { u().editing.rpe = +d.n; },
  editSym(d) { u().editing.sym = +d.n; },
  editSave() {
    const e = u().editing;
    const i = S.session.sets.findIndex((x) => x.t === e.t);
    if (e.spinal && (e.rpe == null || e.sym == null)) { toast("Spinal lift: effort and symptom both needed"); return; }
    const patch = { kg: e.kg, reps: e.reps, rpe: e.rpe, sym: e.sym };
    if (e.m != null) patch.m = e.m;
    if (e.secs != null) patch.secs = e.secs;
    if (S.session.sets[i]?.rpe_carried && e.rpe != null) patch.rpe_carried = false;
    editSet(S.session, i, patch);
    u().editing = null;
    toast("Set updated");
  },
  editDelete() {
    const e = u().editing;
    const i = S.session.sets.findIndex((x) => x.t === e.t);
    if (i < 0 || !confirm("Delete this set?")) return;
    deleteSet(S.session, i);
    u().editing = null;
    toast("Set deleted");
  },
  editCancel() { u().editing = null; },

  /* steps & timers */
  tickStep(d) {
    const f = dayBlock(d);
    if (!f) return;
    ensureToday(S.session);
    toggleStep(S.session, u().selectedDate, f.block, f.index);
    buzz(10);
  },
  stepRpe(d) { const f = dayBlock(d); const st = f && findStep(S.session, u().selectedDate, f.block.bid, f.index); if (st) st.rpe = +d.n; },
  stepSym(d) { const f = dayBlock(d); const st = f && findStep(S.session, u().selectedDate, f.block.bid, f.index); if (st) st.sym = +d.n; },
  chain(d) {
    const blocks = S.plan?.days?.[u().selectedDate]?.blocks || [];
    const chain = [];
    for (let i = +d.i; i < blocks.length; i++) {
      const b = blocks[i];
      if (b && b.type === "step" && b.secs) chain.push({ block: b, index: i }); else break;
    }
    ensureToday(S.session);
    T.startStepChain(u().selectedDate, chain);
  },
  startIntervalBlock(d) { const f = dayBlock(d); if (f) T.startInterval(+f.block.work, +f.block.rest, +f.block.rounds); },
  startAmrapBlock(d) { const f = dayBlock(d); if (f) T.startAmrap(+f.block.mins); },
  timers(d) { u().timerMode = d.m; S.timer = null; u().tab = "timers"; },
  setupField(d) { const f = d.f; u().setupVals[f] = Math.max(f === "rounds" || f === "amrap" ? 1 : 5, (u().setupVals[f] || 0) + +d.d); },
  startIntervalSetup() { const v = u().setupVals; T.startInterval(v.work, v.rest, v.rounds); },
  startAmrapSetup() { T.startAmrap(u().setupVals.amrap); },
  startRest(d) { T.startRest(+d.s); },
  pauseTimer() { T.pauseTimer(); },
  amrapRound() { T.amrapRound(); },
  exitTimer() { T.exitTimer(); },
  restAdd() { T.addRest(30); },
  restSkip() { T.skipRest(); },

  /* finish */
  finRpe(d) { S.session.rpe = +d.n; },
  finBack(d) { S.session.back = d.b; },
  saveSession() {
    const s = S.session;
    if (!s.rpe || !s.back) return;
    const now = new Date();
    const done = { ...s, finished: now.toISOString(), synced: false, file: sessionPath(now) };
    const pday = S.plan?.days?.[s.date];
    if (pday) { const c = planCheck(pday, [s], s.date, S.blockState.movements); done.plan_check = { status: c.status, planned_sets: c.planned_sets, done_sets: c.done_sets, planned_steps: c.planned_steps, done_steps: c.done_steps, lifts: c.lifts.map(({ id, planned, done: n, status, plan_kg, top_kg }) => ({ id, planned, done: n, status, ...(plan_kg != null ? { plan_kg } : {}), ...(top_kg != null ? { top_kg } : {}) })), extra: c.extra }; }
    // Save locally first, push after: a killed app can never lose or double-save it.
    S.history = [done, ...S.history].slice(0, 100);
    saveHistory();
    publishFuel(done);
    u().finishReport = buildReport(done);
    S.session = newSession(localISO());
    saveLive();
    Object.assign(u(), { editKg: {}, editReps: {}, editRpe: {}, rpeConfirmed: {}, editSym: {}, editM: {}, editSecs: {}, editing: null, stale: false });
    T.skipRest();
    pushSession(done).then((res) => {
      const h = S.history.find((x) => x.file === done.file);
      if (h && res.ok) { h.synced = true; saveHistory(); }
      toast(res.ok ? "Saved + synced to GitHub ✓" : S.cfg.token ? "Saved on phone — sync failed, retry from LOG" : "Saved on phone (no token set)");
      render();
    });
  },
  async copyReport() {
    try { await navigator.clipboard.writeText(u().finishReport); toast("Copied"); }
    catch { toast("Long-press the text to copy"); }
  },
  closeReport() { u().finishReport = null; u().tab = "log"; },

  /* unfinished session from an earlier day */
  staleContinue() { u().stale = false; },
  staleSave() { u().stale = false; u().tab = "finish"; },
  staleDiscard() {
    if (!confirm(`Discard the unfinished session from ${S.session.date}? A copy is kept in the backup export.`)) return;
    const kept = load(KEYS.discarded, []);
    save(KEYS.discarded, [{ ...S.session, discarded: new Date().toISOString() }, ...kept].slice(0, 10));
    S.session = newSession(localISO());
    u().stale = false;
  },

  /* log & sync */
  syncNow() { u().syncMsg = "Syncing…"; render(); syncUnsent().then(render); },
  pullRepo() {
    toast("Pulling history…");
    pullRemoteSessions().then((r) => { toast(r.ok ? `History: ${r.added} new, ${r.total} in repo` : `History pull failed (${r.why})`); render(); });
  },
  logToggle(d) { u().logOpen[d.k] = !u().logOpen[d.k]; },
  logMore() { u().logLimit = (u().logLimit || 40) + 40; },
  wipe() { if (confirm("Clear session history on this phone? Synced sessions stay in the repo.")) { S.history = []; saveHistory(); } },
  exportAll() {
    const blob = new Blob([JSON.stringify({ blockState: S.blockState, history: S.history, live: S.session, discarded: load(KEYS.discarded, []) }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `session-backup-${localISO()}.json`;
    a.click();
  },
};

const INPUT = {
  cfgField(el) { S.cfg[el.dataset.f] = el.value.trim(); save(KEYS.cfg, S.cfg); },
  finNotes(el) { S.session.notes = el.value; saveLive(); },
  pickNewName(el) { if (u().picker) u().picker.newName = el.value; },
  /** Filter the picker in place (no re-render, so the keyboard stays up). A search covers every lift. */
  pickSearch(el) {
    const q = el.value.trim().toLowerCase();
    if (u().picker) u().picker.q = q;
    const sheet = el.closest(".picker");
    let any = false;
    sheet.querySelectorAll(".pkrow").forEach((r) => { const hit = !q || r.dataset.q.includes(q); r.classList.toggle("hide", !hit); if (hit) any = true; });
    sheet.querySelectorAll(".pkgroup").forEach((g) => g.classList.toggle("hide", !!q && !g.querySelector(".pkrow:not(.hide)")));
    const rest = sheet.querySelector(".pkrest"), more = sheet.querySelector(".pkmore");
    const showRest = !!q || u().picker?.showAll;
    if (rest) rest.classList.toggle("hide", !showRest);
    if (more) more.classList.toggle("hide", showRest);
    sheet.querySelector(".pknone").classList.toggle("hide", !q || any);
  },
  liftNote(el) {
    const id = el.dataset.id, v = el.value.trim();
    if (v) S.blockState.notes[id] = el.value; else delete S.blockState.notes[id];
    saveLibrary();
  },
};

/* ── render ── */
/* Stroke icons, 24px grid, drawn in currentColor. */
const ICON = {
  today: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="12" cy="15" r="1.6" fill="currentColor" stroke="none"/>',
  lift: '<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>',
  timers: '<circle cx="12" cy="13.5" r="7"/><path d="M12 13.5V10M10 3h4M18.5 6.5l1.5-1.5"/>',
  finish: '<path d="M5.5 21V4M5.5 4.5h11l-2 3.5 2 3.5h-11"/>',
  log: '<path d="M4 19.5h16M7 16V11M12 16V6M17 16v-3.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
const NAV = [["today", "Today"], ["timers", "Timers"], ["finish", "Finish"], ["log", "Log"]];

/** Live-session pill: what's logged so far and how long since the first entry. */
function livePill() {
  const s = S.session;
  const ts = [...s.sets, ...s.steps].map((x) => x.t).filter((t) => t > 0);
  if (!ts.length) return "";
  const mins = Math.max(0, Math.round((Date.now() - Math.min(...ts)) / 60000));
  return `<button class="livepill" data-act="tab" data-t="finish"><span class="livedot"></span>${s.sets.length} set${s.sets.length === 1 ? "" : "s"}${mins < 240 ? ` · ${mins}m` : ""}</button>`;
}

export function render() {
  saveLive();
  const chips = document.querySelector(".daychips");
  const chipX = chips ? chips.scrollLeft : 0;
  const views = { today: vToday, timers: vTimers, finish: vFinish, log: vLog };
  const offline = !navigator.onLine;
  const fullTimer = u().tab === "timers" && S.timer;
  document.getElementById("app").innerHTML = `
    <header class="${fullTimer ? "ontimer" : ""}"><span class="brand"><span class="mark"></span>Session</span>
      <span class="hdr">${offline ? `<span class="pill offline">Offline</span>` : ""}${livePill()}
        <button class="gear" data-act="tab" data-t="today" data-then="settings" aria-label="settings">${icon("gear")}</button></span></header>
    <main>${views[u().tab]()}</main>
    ${restBar()}
    <nav>${NAV.map(([id, l]) => `<button class="nav ${u().tab === id ? "on" : ""}" data-act="tab" data-t="${id}">${icon(id)}<span>${l}</span>${id === "finish" && S.session.sets.length ? `<i class="navdot">${S.session.sets.length}</i>` : ""}</button>`).join("")}</nav>
    ${liftPicker()}${keypad()}`;
  const c2 = document.querySelector(".daychips");
  if (c2) {
    c2.scrollLeft = chipX;
    if (!chipX) { const on = c2.querySelector(".chip.on"); if (on) c2.scrollLeft = on.offsetLeft - 8; }
  }
  if (u().focusNote) {
    u().focusNote = false;
    const ta = document.querySelector(".cueedit");
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }
  if (u().scrollTo) {
    const el = document.getElementById(u().scrollTo);
    u().scrollTo = null;
    if (el) el.scrollIntoView({ block: "start", behavior: "smooth" });
  }
}

/* ── events: one delegated listener ── */
document.addEventListener("click", (ev) => {
  const el = ev.target.closest("[data-act]");
  if (!el) return;
  const fn = A[el.dataset.act];
  if (!fn) return;
  ev.preventDefault();
  if (el.dataset.act === "noop") { ev.stopPropagation(); return; }
  const out = fn(el.dataset, el);
  if (el.dataset.then && A[el.dataset.then]) A[el.dataset.then](el.dataset, el);
  if (!(out instanceof Promise)) render();
});
document.addEventListener("input", (ev) => {
  const el = ev.target.closest("[data-input]");
  if (el && INPUT[el.dataset.input]) INPUT[el.dataset.input](el);
});
window.addEventListener("online", render);
window.addEventListener("offline", render);

/* ── boot ── */
S.render = render;
boot(localISO());
u().stale = isStale(S.session);
render();
fetchPlan().then((r) => { if (!r.ok) toast(S.planMeta.at ? `Plan not refreshed (${r.why}) — showing last pull` : `No plan found (${r.why})`); render(); });
if (navigator.onLine && (!S.remote.at || Date.now() - S.remote.at > 12 * 3600 * 1000)) pullRemoteSessions().then(render);

/* A resumed PWA never re-runs boot: re-pull the plan on resume (5 min throttle),
   roll the selected day over at midnight, and re-check for a stale session. */
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { saveLive(); return; }
  const today = localISO();
  if (u().selectedDate < today && !u().stale) u().selectedDate = today;
  if (isStale(S.session)) u().stale = true;
  if (S.timer) import("./fx.js").then((f) => f.lockScreen());
  if (!S.planMeta.at || Date.now() - S.planMeta.at > 5 * 60 * 1000) fetchPlan().then(render);
  else render();
});
window.addEventListener("pagehide", saveLive);
