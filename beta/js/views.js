/* Views: pure template functions over S. Every control carries data-act
   (+ data-* args); main.js delegates clicks. No inline handlers, so plan
   text never ends up inside JavaScript. */
import { S } from "./store.js";
import { esc, fmt, localISO, parseISO, effClass, symClass, kgStep } from "./util.js";
import { chipDates, groupLabel } from "./plan.js";
import { findStep, hasContent } from "./session.js";
import { liftHistory, topSet, bestE1rm, suggestNext, describeSets, symptomTrend } from "./history.js";
import { planAge } from "./sync.js";
import { lineChart } from "./charts.js";
import { ringOffset, RING_C } from "./timers.js";
import { moveSpec, stationSpec, current, allSessions, coachCue } from "./specs.js";
import { planCheck, readinessView, STATUS_LABEL } from "./insights.js";
import { liftCatalog, liftsWithHistory } from "./lifts.js";

const VERSION = "v3.2-beta";
const prettyDate = (iso, opts = { weekday: "short", day: "numeric", month: "short" }) => parseISO(iso).toLocaleDateString("en-GB", opts);
const spinePill = `<span class="pill spine" title="spinal: effort + symptom required">SPINE</span>`;
const btns = (vals, act, sel, cls, extra = "") => vals.map((n) => `<button class="rpebtn ${sel(n)}" data-act="${act}" data-n="${n}" ${extra}>${n}</button>`).join("");

/* ── logger card (movements and stations) ── */
function setChip(s, i) {
  const ex = [s.m ? `${s.m}m` : "", s.secs ? fmt(s.secs) : ""].filter(Boolean).join(" ");
  return `<button class="setchip ${s.sym >= 3 ? "bad" : ""}" data-act="editSet" data-t="${s.t}">
    <b>${i + 1}</b> ${s.kg}×${s.reps}${ex ? " " + ex : ""}${s.rpe != null ? ` <i>e${s.rpe}${s.rpe_carried ? "?" : ""}</i>` : ""}${s.sym != null ? ` <i>s${s.sym}</i>` : ""}${s.edited ? " ✎" : ""}</button>`;
}

function setEditor(spec) {
  const e = S.ui.editing;
  const step = spec.step;
  const field = (f, label, d, show) => `<div class="stepper">
      <button class="stepbtn" data-act="editBump" data-f="${f}" data-d="${-d}">−</button>
      <button class="stepcore" data-act="keypad" data-f="${f}" data-edit="1"><div class="stepval">${show}</div><div class="steplbl">${label}</div></button>
      <button class="stepbtn" data-act="editBump" data-f="${f}" data-d="${d}">+</button></div>`;
  return `<div class="editor">
    <div class="rpelab">Edit set</div>
    <div class="steprow">${field("kg", "kg", step, e.kg)}${field("reps", "reps", 1, e.reps)}</div>
    ${e.m != null ? `<div class="steprow">${field("m", "metres", spec.mStep || 5, e.m)}</div>` : ""}
    ${e.secs != null ? `<div class="steprow">${field("secs", "time", 5, fmt(e.secs))}</div>` : ""}
    <div class="rpelab">Effort</div>
    <div class="rperow">${btns([5, 6, 7, 8, 9, 10], "editRpe", (n) => (e.rpe === n ? effClass(n) : ""))}</div>
    ${e.spinal ? `<div class="rpelab">Symptom</div><div class="rperow">${btns([0, 1, 2, 3, 4, 5], "editSym", (n) => (e.sym === n ? symClass(n) : ""))}</div>` : ""}
    <div class="flex">
      <button class="big" data-act="editSave">SAVE</button>
      <button class="big danger" data-act="editDelete">DELETE</button>
    </div>
    <button class="big quiet" data-act="editCancel">CANCEL</button>
  </div>`;
}

/** Coach cue + my own note (seat height, pins, cues), edited inline. */
function cueBox(id, coach) {
  const mine = S.blockState.notes?.[id] || "";
  const editing = S.ui.noteEdit === id;
  return `<div class="cues">
    ${coach ? `<div class="cue coach"><span class="cuelbl">Coach cue</span>${esc(coach)}</div>` : ""}
    ${editing ? `<div class="cue mine editing"><span class="cuelbl">My note</span>
        <textarea class="cueedit" data-input="liftNote" data-id="${esc(id)}" placeholder="Seat 4 · pins at 7 · brace before unrack">${esc(mine)}</textarea>
        <button class="cuedone" data-act="noteDone">DONE</button></div>`
      : mine ? `<button class="cue mine" data-act="noteEdit" data-id="${esc(id)}"><span class="cuelbl">My note <i>edit</i></span>${esc(mine)}</button>`
      : `<button class="cueadd" data-act="noteEdit" data-id="${esc(id)}">+ note: seat, pins, cues</button>`}
  </div>`;
}

/**
 * Set table: one row per planned set. Logged rows show what was done (tap to
 * edit); the next row is live with a one-tap tick; the rest show the target.
 * PREV is the same set number from the last session of this lift.
 */
function setTable(spec, sets, last, cur, need, idAttrs, rx) {
  const prev = (i) => { const p = last?.sets?.[i]; return p ? `${p.kg}×${p.reps}` : "—"; };
  const extra = (x) => [x.m != null && x.m !== "" ? `${x.m}m` : "", x.secs ? fmt(x.secs) : ""].filter(Boolean).join(" ");
  const val = (x) => `${x.kg}<i>×</i>${x.reps ?? 1}${extra(x) ? ` <em>${extra(x)}</em>` : ""}`;
  const rows = sets.map((s, i) => `<button class="strow done ${s.sym >= 3 ? "bad" : ""}" data-act="editSet" data-t="${s.t}">
      <span class="stn">${i + 1}</span><span class="stprev">${prev(i)}</span>
      <span class="stval">${val(s)}${s.rpe != null ? ` <u>e${s.rpe}${s.rpe_carried ? "?" : ""}</u>` : ""}${s.sym != null ? ` <u class="${s.sym >= 3 ? "hi" : ""}">s${s.sym}</u>` : ""}${s.edited ? " ✎" : ""}</span>
      <span class="sttick on">✓</span></button>`);
  const n = sets.length;
  rows.push(`<div class="strow live ${n >= rx.sets ? "extra" : ""}">
      <span class="stn">${n >= rx.sets ? "+" : n + 1}</span><span class="stprev">${prev(n)}</span>
      <span class="stval">${val({ ...cur, reps: cur.reps ?? 1 })}</span>
      <button class="sttick" ${need ? "disabled" : ""} data-act="logSet" ${idAttrs} data-rest="${rx.rest || ""}" aria-label="log set ${n + 1}">✓</button></div>`);
  for (let i = n + 1; i < rx.sets; i++) rows.push(`<div class="strow todo"><span class="stn">${i + 1}</span><span class="stprev">${prev(i)}</span><span class="stval">${val({ ...cur, reps: cur.reps ?? 1 })}</span><span class="sttick"></span></div>`);
  return `<div class="settable"><div class="sthead"><span>Set</span><span>Prev</span><span>kg × reps</span><span></span></div>${rows.join("")}</div>`;
}

export function loggerCard(spec, { showLast = false } = {}) {
  const sets = S.session.sets.filter((s) => s.id === spec.id && !!s.unplanned === !!spec.unplanned);
  const done = sets.length;
  const rx = spec.rx;
  const openKey = spec.unplanned ? "u:" + spec.id : spec.id;
  const open = S.ui.openMove === openKey;
  const cur = current(spec);
  const hist = liftHistory(allSessions(), spec.id);
  const last = hist[0];
  const target = rx.fromDay
    ? [spec.station ? `${rx.sets} sets${spec.m != null ? ` × ${spec.m} m` : ""}${spec.reps != null ? ` × ${spec.reps}` : ""}${spec.secs != null ? ` in ${fmt(spec.secs)}` : ""}` : `${rx.sets} × ${rx.reps}`, rx.kg != null ? `plan ${rx.kg} kg` : "", rx.effort ? `eff ${esc(rx.effort)}` : "", rx.rest ? `rest ${fmt(rx.rest)}` : ""].filter(Boolean).join(" · ")
    : spec.station ? `${spec.kg} kg${spec.m != null ? ` · ${spec.m} m` : ""}` : `${spec.lib.kg} kg · ${spec.lib.reps} reps · ${spec.lib.sets} sets`;
  const pips = Array.from({ length: Math.max(rx.sets, done) }).map((_, i) => `<span class="pip ${i < done ? "done" : ""} ${i >= rx.sets ? "extra" : ""}"></span>`).join("");
  const symAlert = (cur.sym != null && cur.sym >= 3) || sets.some((s) => s.sym >= 3);
  const lastLine = last ? `last ${last.date.slice(5)} · ${describeSets(last.sets)}` : "not yet logged";

  const state = symAlert ? "alert" : done >= rx.sets ? "complete" : done ? "partial" : "";
  const pct = Math.min(100, Math.round((done / Math.max(1, rx.sets)) * 100));
  const uAttr = spec.unplanned ? ` data-u="1"` : "";
  const head = `<button class="row" data-act="open" data-id="${esc(spec.id)}" data-bid="${esc(spec.bid)}"${uAttr}>
    <span class="rowmain">
      <span class="tags">${spec.unplanned ? `<span class="pill extra">ADDED</span>` : ""}${spec.spinal ? spinePill : ""}${spec.station ? `<span class="pill station">STATION</span>` : ""}</span>
      <span class="mname">${esc(spec.name)}</span>
      <span class="msub">${target}</span>
      ${showLast || (!open && last) ? `<span class="msub dim">${esc(lastLine)}</span>` : ""}</span>
    <span class="count"><b>${done}</b><i>/${rx.sets}</i><span class="pips">${pips}</span></span>
    <span class="rowbar" style="width:${pct}%"></span>
  </button>`;
  const wrap = (inner) => `<div class="card ${state} ${open ? "open" : ""}" id="card-${esc(spec.unplanned ? "u-" + spec.id : spec.bid || spec.id)}">${inner}</div>`;
  if (!open) return wrap(head);

  const editingHere = S.ui.editing && sets.some((s) => s.t === S.ui.editing.t);
  const sugg = !spec.station && last ? suggestNext(last.sets, spec.lib) : null;
  const stepper = (f, label, d, val, show) => `<div class="stepper">
      <button class="stepbtn" data-act="bump" data-id="${esc(spec.id)}" data-bid="${esc(spec.bid)}" data-f="${f}" data-d="${-d}">−</button>
      <button class="stepcore" data-act="keypad" data-id="${esc(spec.id)}" data-bid="${esc(spec.bid)}" data-f="${f}"><div class="stepval">${show ?? val}</div><div class="steplbl">${label} · tap</div></button>
      <button class="stepbtn" data-act="bump" data-id="${esc(spec.id)}" data-bid="${esc(spec.bid)}" data-f="${f}" data-d="${d}">+</button></div>`;
  const effSel = (n) => (cur.rpe === n ? (cur.confirmed ? effClass(n) : "sugg") : "");
  const need = spec.spinal && (cur.rpe == null || !cur.confirmed || cur.sym == null);
  const logLabel = `LOG SET ${done + 1} — ${cur.kg} kg${cur.reps != null ? ` × ${cur.reps}` : ""}${cur.m != null ? ` · ${cur.m} m` : ""}${cur.secs != null ? ` · ${fmt(cur.secs)}` : ""}`;
  const idAttrs = `data-id="${esc(spec.id)}" data-bid="${esc(spec.bid)}"${uAttr}`;

  return wrap(`${head}<div class="logger">
    ${cueBox(spec.id, spec.cue)}
    ${last ? `<div class="lasttime"><span>Last time (${prettyDate(last.date)}): ${esc(describeSets(last.sets))}</span>
      ${sugg ? `<button class="usebtn" data-act="useKg" ${idAttrs} data-kg="${sugg.kg}">${sugg.kg === topSet(last.sets).kg ? "repeat" : "go"} ${sugg.kg} kg</button>` : ""}
      ${sugg ? `<span class="dim small2">${esc(sugg.why)}</span>` : ""}</div>` : ""}
    ${setTable(spec, sets, last, cur, need, idAttrs, rx)}
    ${editingHere ? setEditor(spec) : `
    <div class="steprow">${stepper("kg", "kg", spec.step, cur.kg)}${cur.reps != null ? stepper("reps", "reps", 1, cur.reps) : ""}</div>
    ${cur.m != null || cur.secs != null ? `<div class="steprow">${cur.m != null ? stepper("m", "metres", spec.mStep || 5, cur.m) : ""}${cur.secs != null ? stepper("secs", "time", 5, cur.secs, fmt(cur.secs)) : ""}</div>` : ""}
    <div class="rpelab">Effort${spec.spinal ? " — required" : ""}${cur.rpe != null && !cur.confirmed ? ` <span class="rpehint">dashed = last set's, tap to confirm</span>` : ""}</div>
    <div class="rperow">${btns([5, 6, 7, 8, 9, 10], "rpe", effSel, "", idAttrs)}</div>
    ${spec.spinal ? `<div class="rpelab">Symptom — required, fresh every set <span class="rpehint">0 = nothing</span></div>
    <div class="rperow">${btns([0, 1, 2, 3, 4, 5], "sym", (n) => (cur.sym === n ? symClass(n) : ""), "", idAttrs)}</div>` : ""}
    ${symAlert ? `<div class="banner">Symptom 3+ — stop this lift. Log it, then move on.</div>` : ""}
    <button class="big" ${need ? "disabled" : ""} data-act="logSet" ${idAttrs} data-rest="${rx.rest || ""}">${logLabel}</button>`}
    <div class="cardfoot"><button class="link" data-act="liftDetail" data-id="${esc(spec.id)}">history &amp; progress ›</button>
    ${spec.unplanned && !done ? `<button class="link dim" data-act="removeAdded" data-id="${esc(spec.id)}">remove from today</button>` : ""}</div>
  </div>`);
}

/* ── TODAY blocks ── */
function renderBlock(b, i, date) {
  if (!b || typeof b !== "object") return "";
  if (b.type === "note") {
    const firstNote = S.plan.days[date].blocks.find((x) => x && x.type === "note") === b;
    const open = firstNote || S.ui.noteOpen[date + b.bid];
    const lbl = `<span class="notelbl">${firstNote ? "Coach" : "Note"}</span>`;
    return open ? `<div class="noteblock">${lbl}${esc(b.text)}${firstNote ? "" : ` <button class="link" data-act="noteToggle" data-bid="${esc(b.bid)}">less</button>`}</div>`
      : `<button class="noteblock collapsed" data-act="noteToggle" data-bid="${esc(b.bid)}">${lbl}<span>${esc(b.text)}</span></button>`;
  }
  if (b.type === "step") {
    const st = findStep(S.session, date, b.bid, i);
    const a = `data-bid="${esc(b.bid)}" data-i="${i}"`;
    return `<div class="stepcard ${st ? "ticked" : ""}">
      <button class="steptick" data-act="tickStep" ${a} aria-label="tick">${st ? "✓" : ""}</button>
      <div class="stepbody">
        <div class="steplabel"><span>${esc(b.label)} ${b.spinal ? spinePill : ""}</span>${b.secs ? `<span class="stepsecs">${fmt(b.secs)}</span>` : ""}</div>
        ${b.detail ? `<div class="msub">${esc(b.detail)}</div>` : ""}
        ${b.secs && !st ? `<button class="chipstart" data-act="chain" data-i="${i}">▶ START (auto-advances through timed steps)</button>` : ""}
        ${st && b.rpe ? `
        <div class="rpelab">Effort</div>
        <div class="rperow">${btns([5, 6, 7, 8, 9, 10], "stepRpe", (n) => (st.rpe === n ? effClass(n) : ""), "", a)}</div>
        ${b.spinal ? `<div class="rpelab">Symptom <span class="rpehint">0 = nothing</span></div>
        <div class="rperow">${btns([0, 1, 2, 3, 4, 5], "stepSym", (n) => (st.sym === n ? symClass(n) : ""), "", a)}</div>` : ""}
        ${b.spinal && (!st.rpe || st.sym == null) ? `<div class="msub warn">Both required — effort and symptom</div>` : ""}
        ${st.sym >= 3 ? `<div class="banner">Symptom 3+ — stop.</div>` : ""}` : ""}
      </div></div>`;
  }
  if (b.type === "interval") return `<div class="hist"><div class="mname">${esc(b.label || "Intervals")}</div>
    <div class="msub">${b.rounds} × ${fmt(b.work)} work / ${fmt(b.rest)} rest</div>
    <button class="big" data-act="startIntervalBlock" data-i="${i}">START</button></div>`;
  if (b.type === "amrap") return `<div class="hist"><div class="mname">${esc(b.label || "AMRAP")}</div>
    <div class="msub">${b.mins} minutes</div>
    ${Array.isArray(b.items) ? `<div class="amrapitems">${b.items.map((it, n) => `<div class="amrapitem"><span class="stepnumsm">${n + 1}</span>${esc(it)}</div>`).join("")}</div>` : ""}
    <button class="big" data-act="startAmrapBlock" data-i="${i}">START</button></div>`;
  if (b.type === "movement") {
    const m = S.blockState.movements.find((x) => x.id === b.id);
    return m ? loggerCard(moveSpec(m, b)) : "";
  }
  if (b.type === "station") return loggerCard(stationSpec(b));
  return ""; // unknown block types are ignored, never a crash
}

function renderGroup(g, items, date) {
  const key = date + ":" + g;
  const open = !!S.ui.grpOpen[key];
  const steps = items.filter(({ b }) => b.type === "step");
  const secs = steps.reduce((a, { b }) => a + (+b.secs || 0), 0);
  const done = steps.filter(({ b, i }) => findStep(S.session, date, b.bid, i)).length;
  const all = done === steps.length && steps.length > 0;
  const firstTimed = items.find(({ b }) => b.type === "step" && b.secs);
  return `<div class="grpcard ${all ? "grpdone" : ""}">
    <button class="grphead" data-act="toggleGrp" data-g="${esc(g)}">
      <span class="grpchev ${open ? "open" : ""}">›</span>
      <span class="grpname">${esc(groupLabel(g))}${all ? " ✓" : ""}</span>
      <span class="grpmeta">${done}/${steps.length}${secs ? " · " + fmt(secs) : ""}</span>
    </button>
    ${!open && !all && firstTimed ? `<button class="chipstart" style="margin:0 12px 12px" data-act="chain" data-i="${firstTimed.i}">▶ START ALL</button>` : ""}
    ${open ? `<div class="grpbody">${items.map(({ b, i }) => renderBlock(b, i, date)).join("")}</div>` : ""}
  </div>`;
}

function renderBlocks(day, date) {
  const blocks = day.blocks || [];
  const out = [];
  let i = 0;
  while (i < blocks.length) {
    const g = blocks[i] && blocks[i].grp;
    if (!g) { out.push(renderBlock(blocks[i], i, date)); i++; continue; }
    const items = [];
    while (i < blocks.length && blocks[i] && blocks[i].grp === g) { items.push({ b: blocks[i], i }); i++; }
    out.push(renderGroup(g, items, date));
  }
  return out.join("");
}

/** Main-work strip: the day's lifts and stations up top, tap to jump. */
function mainStrip(day, pool) {
  const work = (day.blocks || []).filter((b) => b && (b.type === "movement" || b.type === "station"));
  if (work.length < 2) return "";
  return `<div class="strip">${work.map((b) => {
    const spec = b.type === "station" ? stationSpec(b) : (() => { const m = S.blockState.movements.find((x) => x.id === b.id); return m && moveSpec(m, b); })();
    if (!spec) return "";
    const n = pool.sets.filter((s) => s.id === spec.id).length;
    const full = n >= spec.rx.sets;
    return `<button class="stripitem ${full ? "full" : n ? "part" : ""}" data-act="jump" data-id="${esc(spec.id)}" data-bid="${esc(b.bid)}">${esc(spec.name.replace(/\s*\(.*\)$/, ""))} <b>${n}/${spec.rx.sets}</b></button>`;
  }).join("")}</div>`;
}

function staleCard() {
  const s = S.session;
  return `<div class="stale">
    <div class="mname">Unfinished session from ${prettyDate(s.date, { weekday: "long", day: "numeric", month: "short" })}</div>
    <div class="msub">${s.sets.length} sets · ${s.steps.length} steps · ${s.rounds.length} rounds</div>
    <div class="flex">
      <button class="big" data-act="staleSave">SAVE IT</button>
      <button class="big quiet" data-act="staleContinue">CONTINUE</button>
    </div>
    <button class="link danger" data-act="staleDiscard">discard it</button>
  </div>`;
}

/** Every session for a date: finished ones plus the live one if it is that day's. */
export function sessionsOn(date) {
  const out = allSessions().filter((h) => h.date === date);
  if (S.session.date === date && hasContent(S.session)) out.push(S.session);
  return out;
}
export function dayCheck(date) {
  const day = S.plan?.days?.[date];
  if (!day) return null;
  return planCheck(day, sessionsOn(date), date, S.blockState.movements);
}

function readinessCard(date) {
  const v = readinessView(S.readiness?.[date]);
  if (!v) return "";
  const stat = (k, val, sub, bad) => val == null ? "" : `<div class="rstat ${bad ? "bad" : ""}"><span>${k}</span><b>${val}</b>${sub ? `<i>${sub}</i>` : ""}</div>`;
  const sleep = v.sleepMin != null ? `${Math.floor(v.sleepMin / 60)}h${String(v.sleepMin % 60).padStart(2, "0")}` : null;
  return `<div class="ready r-${v.tone}">
    <div class="rhead"><span class="rlbl">Readiness${v.at ? ` · ${esc(v.at)}` : ""}</span>${v.verdict ? `<span class="rverdict">${esc(v.verdict)}</span>` : ""}</div>
    ${v.headline ? `<div class="rcall">${esc(v.headline)}</div>` : ""}
    <div class="rstats">${stat("HRV", v.hrv, v.hrvAvg != null ? `7d ${Math.round(v.hrvAvg)}` : "", v.flags.hrvLow)}${stat("RHR", v.rhr, "", v.flags.rhrHigh)}${stat("Sleep", sleep, v.sleepScore != null ? `score ${v.sleepScore}` : "", v.flags.sleepLow)}</div>
    ${v.reasons.length ? `<ul class="rreasons">${v.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}
    ${v.context ? `<div class="rnote">${esc(v.context)}</div>` : ""}
  </div>`;
}

function changesCard() {
  const c = S.planChanges;
  const t = localISO();
  const days = (c?.days || []).filter((d) => d.date >= t);
  if (!days.length) return "";
  const at = new Date(c.at);
  const when = localISO(at) === t ? at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : prettyDate(localISO(at));
  let shown = 0;
  const MAX = 7;
  const body = days.map((d) => {
    const items = d.items.slice(0, Math.max(0, MAX - shown));
    shown += items.length;
    return items.length ? `<div class="chday"><b>${d.date === t ? "Today" : prettyDate(d.date)}</b>${items.map((i) => `<div class="chitem">${esc(i)}</div>`).join("")}</div>` : "";
  }).join("");
  const total = days.reduce((a, d) => a + d.items.length, 0);
  return `<div class="changes">
    <div class="chtitle">Plan updated ${esc(when)}</div>
    ${body}${total > shown ? `<div class="chitem dim">+${total - shown} more</div>` : ""}
    <button class="chok" data-act="dismissChanges">GOT IT</button>
  </div>`;
}

/** Lifts added to today's session with "+ Add lift", then the button itself. Today only. */
function addedSection(date) {
  if (date !== localISO()) return "";
  const ids = S.session.date === date ? S.session.unplanned || [] : [];
  const cards = ids.map((id) => { const m = S.blockState.movements.find((x) => x.id === id); return m ? loggerCard({ ...moveSpec(m, null), unplanned: true }) : ""; }).join("");
  return `${ids.length ? `<div class="small">Added today</div>` : ""}${cards}
    <button class="addlift" data-act="pickerOpen"><span>+</span> Add lift</button>`;
}

/** The "+ Add lift" sheet: search, plan lifts, recent lifts, show all, new lift. */
export function liftPicker() {
  const p = S.ui.picker;
  if (!p) return "";
  if (p.creating) return `<div class="kpwrap" data-act="pickerClose"><div class="kp picker" data-act="noop">
    <div class="kplabel">New lift</div>
    <input class="field" data-input="pickNewName" placeholder="Name, e.g. Cable Fly" value="${esc(p.newName)}" autocomplete="off">
    <div class="rpelab">kg step</div>
    <div class="rperow">${[0.5, 1, 2.5, 5].map((v) => `<button class="rpebtn plain ${p.newStep === v ? "sel-lo" : ""}" data-act="pickStep" data-v="${v}">${v}</button>`).join("")}</div>
    <div class="rpelab">Spinal load? <span class="rpehint">yes = effort + symptom every set</span></div>
    <div class="flex"><button class="big ${p.newSpinal ? "" : "quiet"}" data-act="pickSpinal" data-v="1">YES</button><button class="big ${p.newSpinal ? "quiet" : ""}" data-act="pickSpinal" data-v="0">NO</button></div>
    <div class="flex"><button class="big quiet" data-act="pickBack">BACK</button><button class="big" data-act="createLift">ADD LIFT</button></div>
  </div></div>`;
  const planIds = (Array.isArray(S.rawPlan?.movements) ? S.rawPlan.movements : []).map((m) => m && m.id).filter(Boolean);
  const cat = liftCatalog({ library: S.blockState.movements, planIds, sessions: allSessions(), today: localISO() });
  const q = (p.q || "").toLowerCase();
  const row = (m) => `<button class="pkrow ${q && !String(m.name).toLowerCase().includes(q) ? "hide" : ""}" data-act="pickLift" data-id="${esc(m.id)}" data-q="${esc(String(m.name).toLowerCase())}">
      <span>${esc(m.name)}</span>${m.spinal ? spinePill : ""}</button>`;
  const group = (title, list) => list.length ? `<div class="pkgroup"><div class="pkhead">${title}</div>${list.map(row).join("")}</div>` : "";
  // A search looks through everything; otherwise "Show all" reveals the rest.
  const showRest = p.showAll || q;
  return `<div class="kpwrap" data-act="pickerClose"><div class="kp picker" data-act="noop">
    <div class="kplabel">Add a lift to today</div>
    <input class="field" type="search" data-input="pickSearch" placeholder="Search lifts" value="${esc(p.q || "")}" autocomplete="off">
    <div class="pklist">
      ${group("In the plan", cat.plan)}${group("Logged in the last 6 weeks", cat.recent)}
      ${cat.rest.length ? `<button class="pkmore ${showRest ? "hide" : ""}" data-act="pickAll">Show all (${cat.rest.length} more)</button><div class="pkrest ${showRest ? "" : "hide"}">${group("All other lifts", cat.rest)}</div>` : ""}
      <div class="pknone ${q && ![...cat.plan, ...cat.recent, ...cat.rest].some((m) => String(m.name).toLowerCase().includes(q)) ? "" : "hide"}">No match.</div>
    </div>
    <div class="flex"><button class="big quiet" data-act="pickerClose">CLOSE</button><button class="big" data-act="pickNew">+ NEW LIFT</button></div>
  </div></div>`;
}

export function vToday() {
  if (S.ui.showSettings) return vSettings();
  const t = localISO();
  const date = S.ui.selectedDate;
  const plan = S.plan;
  const wk = plan?.week || "—";
  const wkShort = wk.length > 70 ? wk.slice(0, 70).replace(/[\s,.;—-]+$/, "") + "…" : wk;
  const head = plan ? `<div class="planbar">
      <button class="planhead" data-act="togglePlan"><span class="chev ${S.ui.planOpen ? "open" : ""}">›</span>
        <span class="planline">Plan: ${esc(S.ui.planOpen ? "this block" : wkShort)}</span></button>
      ${S.ui.planOpen ? `<p class="hint planbody">${esc(wk)}</p>` : ""}
      <div class="planstatus"><button class="link" data-act="refreshPlan">refresh</button>
        ${S.planMeta.ok === false ? `<span class="warn">⚠ not refreshed${planAge() ? ` · last pull ${planAge()}` : ""}</span>` : `<span class="dim">pulled ${planAge() || "—"}</span>`}</div>
    </div>` : `<p class="hint">No plan loaded. <button class="link" data-act="refreshPlan">Pull plan from repo</button></p>`;
  const dates = chipDates(plan, t);
  const chips = dates.length ? `<div class="daychips">${dates.map((d) => {
    const pd = parseISO(d);
    const chk = d <= t ? dayCheck(d) : null;
    // Past days show planned vs done; today only once something is logged.
    const st = chk && chk.status !== "none" && (d < t || chk.status !== "missed") ? chk.status : "";
    return `<button class="chip ${d === date ? "on" : ""} ${d === t ? "istoday" : ""} ${d < t ? "past" : ""}" data-act="pickDay" data-d="${d}" ${st ? `title="${STATUS_LABEL[st]}"` : ""}>
      <span class="cwd">${pd.toLocaleDateString("en-GB", { weekday: "short" })}</span><span class="cnum">${pd.getDate()}</span>
      <span class="cdot ${st ? "s-" + st : ""}"></span></button>`;
  }).join("")}</div>` : "";
  const day = plan?.days?.[date];
  const ready = readinessCard(date);
  const changes = changesCard();
  const kicker = date === t ? `Today · ${prettyDate(date, { weekday: "long", day: "numeric", month: "short" })}` : `${date > t ? "Upcoming" : "Past"} · ${prettyDate(date, { weekday: "long", day: "numeric", month: "short" })}`;
  const stale = S.ui.stale ? staleCard() : "";
  if (!day) return `<div class="page">${stale}${changes}${chips}<div class="hero"><div class="kicker">${kicker}</div><div class="daytitle">Rest day</div>
    <div class="msub">Nothing scheduled.</div>${ready}</div>${addedSection(date)}${head}</div>`;
  const blocks = day.blocks || [];
  const work = blocks.filter((b) => b && (b.type === "movement" || b.type === "station"));
  const steps = blocks.filter((b) => b && b.type === "step");
  // Everything logged on this date: finished sessions plus the live one.
  const pool = { sets: sessionsOn(date).flatMap((s) => s.sets || []).filter((s) => !s.unplanned), steps: sessionsOn(date).flatMap((s) => s.steps || []) };
  let planned = 0, doneSets = 0;
  for (const b of work) {
    const spec = b.type === "station" ? stationSpec(b) : (() => { const m = S.blockState.movements.find((x) => x.id === b.id); return m && moveSpec(m, b); })();
    if (!spec) continue;
    planned += spec.rx.sets;
    doneSets += Math.min(spec.rx.sets, pool.sets.filter((s) => s.id === spec.id).length);
  }
  const stepsDone = steps.filter((b) => findStep(pool, date, b.bid, blocks.indexOf(b))).length;
  const totalUnits = planned + steps.length, doneUnits = doneSets + stepsDone;
  const pct = totalUnits ? Math.round((doneUnits / totalUnits) * 100) : 0;
  const meta = [
    day.rpe ? `<span class="meta"><b>RPE ${esc(day.rpe)}</b> target</span>` : "",
    work.length ? `<span class="meta"><b>${work.length}</b> ${work.length === 1 ? "lift" : "lifts"}</span>` : "",
    steps.length ? `<span class="meta"><b>${steps.length}</b> ${steps.length === 1 ? "step" : "steps"}</span>` : "",
  ].join("");
  const chk0 = date < t ? dayCheck(date) : null;
  const chk = chk0 && chk0.status !== "none" ? chk0 : null;
  return `<div class="page">${stale}${changes}${chips}
    <div class="hero">
      <div class="kicker">${kicker}</div>
      ${S.planMeta.ok === false ? `<button class="warnline" data-act="refreshPlan">⚠ Plan not refreshed${planAge() ? ` · last pull ${planAge()}` : ""} · tap to retry</button>` : ""}
      <div class="daytitle">${esc(day.title)}</div>
      <div class="metas">${meta}${chk ? `<span class="meta st-${chk.status}"><b>${STATUS_LABEL[chk.status]}</b></span>` : ""}</div>
      ${ready}
      ${totalUnits ? `<div class="progress"><span style="width:${pct}%"></span></div><div class="progresslbl">${doneUnits} of ${totalUnits} done</div>` : ""}
    </div>
    ${mainStrip(day, pool)}
    ${renderBlocks(day, date)}
    ${addedSection(date)}
    ${head}
  </div>`;
}

export function vSettings() {
  const pending = S.history.filter((h) => !h.synced).length;
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const r = S.remote;
  return `<div class="page">
    <div class="small">GitHub sync</div>
    <p class="hint">Fine-grained token · this repo only · Contents read/write. Stored on this phone only. Repo is public — synced logs are publicly visible.</p>
    <input class="field" placeholder="owner" value="${esc(S.cfg.owner)}" data-input="cfgField" data-f="owner" autocomplete="off">
    <input class="field" placeholder="repo" value="${esc(S.cfg.repo)}" data-input="cfgField" data-f="repo" autocomplete="off">
    <input class="field" type="password" placeholder="github token (fine-grained)" value="${esc(S.cfg.token)}" data-input="cfgField" data-f="token" autocomplete="off">
    <button class="big" data-act="syncNow">SYNC NOW${pending ? ` (${pending} pending)` : ""}</button>
    <p class="hint">${esc(S.ui.syncMsg)}</p>
    <div class="small">History from repo</div>
    <p class="hint">${Object.keys(r.files || {}).length} sessions cached${r.at ? ` · pulled ${new Date(r.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : " · never pulled"}. Used for lift history and trends.</p>
    <button class="big quiet" data-act="pullRepo">PULL HISTORY FROM REPO</button>
    ${standalone ? "" : `<p class="hint" style="margin-top:14px">Install: Share → Add to Home Screen (iPhone) or ⋮ → Install app (Android). Runs offline once installed.</p>`}
    <p class="hint" style="margin-top:14px">${VERSION} · <a class="link" href="tests/">run self-tests</a></p>
    <button class="back" data-act="settings">← back</button>
  </div>`;
}

/* ── LOG › By lift ── */
/** Every lift with history: name, last session, top set. Tap for its chart and settings. */
function vByLift() {
  if (S.ui.liftDetail) return vLiftDetail(S.ui.liftDetail);
  const all = allSessions();
  const lifts = liftsWithHistory(all);
  if (!lifts.length) return `<p class="hint">No lifts logged yet.${S.remote.at ? "" : ` <button class="link" data-act="pullRepo">pull history from repo</button>`}</p>`;
  return lifts.map((l) => {
    const m = S.blockState.movements.find((x) => x.id === l.id);
    const last = liftHistory(all, l.id)[0];
    const top = last ? topSet(last.sets) : null;
    return `<button class="hist liftrow" data-act="liftDetail" data-id="${esc(l.id)}">
      <div class="histhead"><span class="mname" style="font-size:15px">${esc(m?.name || l.name)} ${m?.spinal ? spinePill : ""}</span><span class="tilego">›</span></div>
      <div class="msub">last ${prettyDate(l.last)}${top ? ` · top ${top.kg} kg × ${top.reps}` : ""} · ${l.sessions} session${l.sessions === 1 ? "" : "s"}</div>
      ${m ? `<div class="msub dim">working ${m.kg} kg${S.blockState.notes?.[l.id] ? " · has note" : ""}</div>` : ""}
    </button>`;
  }).join("");
}

function vLiftDetail(id) {
  const m = S.blockState.movements.find((x) => x.id === id);
  const all = allSessions();
  const hist = liftHistory(all, id);
  const name = m?.name || hist[0]?.sets[0]?.name || id;
  const metric = S.ui.metric;
  const chron = [...hist].reverse();
  const pts = chron.map((h) => {
    const top = topSet(h.sets);
    const y = metric === "e1rm" ? bestE1rm(h.sets) : top.kg;
    return { label: prettyDate(h.date, { day: "numeric", month: "short" }), y, text: `${prettyDate(h.date)} · ${metric === "e1rm" ? `est. 1RM ${y} kg` : `top set ${top.kg} kg × ${top.reps}`}` };
  });
  const best = hist.length ? Math.max(...hist.map((h) => bestE1rm(h.sets))) : 0;
  const r = S.remote;
  return `<div class="liftdetail">
    <button class="back" data-act="liftBack">← all lifts</button>
    <div class="daytitle" style="font-size:21px">${esc(name)} ${m?.spinal ? spinePill : ""}</div>
    <div class="stats">
      <div><b>${hist.length}</b><span>sessions</span></div>
      <div><b>${hist[0] ? topSet(hist[0].sets).kg : "—"}</b><span>last top kg</span></div>
      <div><b>${best ? Math.round(best) : "—"}</b><span>best est. 1RM</span></div>
    </div>
    ${m ? `<div class="small">Working weight <span class="rpehint">used as the starting kg next time</span></div>
    <div class="stepper">
      <button class="stepbtn" data-act="libBump" data-id="${esc(id)}" data-d="${-kgStep(m, m.kg)}">−</button>
      <button class="stepcore" data-act="keypad" data-lib="${esc(id)}" data-f="kg"><div class="stepval">${m.kg}</div><div class="steplbl">kg · tap</div></button>
      <button class="stepbtn" data-act="libBump" data-id="${esc(id)}" data-d="${kgStep(m, m.kg)}">+</button></div>` : ""}
    <div class="small">Notes</div>
    ${cueBox(id, coachCue(id, null))}
    <div class="seg">
      <button class="${metric === "kg" ? "on" : ""}" data-act="metric" data-m="kg">Top set kg</button>
      <button class="${metric === "e1rm" ? "on" : ""}" data-act="metric" data-m="e1rm">Est. 1RM (Epley)</button>
    </div>
    ${lineChart(pts, { id: "lift", tip: S.ui.chartTip.lift, title: `${name} ${metric}`, fmtY: (v) => v })}
    ${!r.at ? `<button class="big quiet" data-act="pullRepo">PULL OLDER SESSIONS FROM REPO</button>` : ""}
    <div class="small">Every session</div>
    ${hist.map((h) => `<div class="hist">
      <div class="histhead"><span class="mname" style="font-size:15px">${prettyDate(h.date)}</span><span class="dim mono">${h.fromRepo ? "repo" : "phone"}</span></div>
      <div class="msub">${h.sets.map((s) => `${s.kg}×${s.reps}${s.rpe != null ? ` e${s.rpe}` : ""}${s.sym != null ? ` s${s.sym}` : ""}${s.m ? ` ${s.m}m` : ""}${s.secs ? ` ${fmt(s.secs)}` : ""}`).join(" · ")}</div>
      <div class="msub dim">best est. 1RM ${bestE1rm(h.sets)} kg</div></div>`).join("") || `<p class="hint">Not logged yet.</p>`}
  </div>`;
}

/* ── TIMERS ── */
export function vTimers() {
  const u = S.ui, t = S.timer, sv = u.setupVals;
  if (u.timerMode === "interval" && !t) return `<div class="page">
    <button class="back" data-act="exitTimer">← back</button>
    ${["work", "rest", "rounds"].map((f) => `<div class="center pad"><div class="stepper">
        <button class="stepbtn" data-act="setupField" data-f="${f}" data-d="${f === "rounds" ? -1 : -15}">−</button>
        <div class="stepcore"><div class="stepval">${f === "rounds" ? sv[f] : fmt(sv[f])}</div><div class="steplbl">${f}</div></div>
        <button class="stepbtn" data-act="setupField" data-f="${f}" data-d="${f === "rounds" ? 1 : 15}">+</button></div></div>`).join("")}
    <button class="big" data-act="startIntervalSetup">START — ${sv.rounds} × ${fmt(sv.work)} / ${fmt(sv.rest)}</button>
    <div class="wl">screen stays awake while the timer runs</div></div>`;
  if (u.timerMode === "amrap" && !t) return `<div class="page">
    <button class="back" data-act="exitTimer">← back</button>
    <div class="center pad"><div class="stepper">
      <button class="stepbtn" data-act="setupField" data-f="amrap" data-d="-1">−</button>
      <div class="stepcore"><div class="stepval">${sv.amrap}</div><div class="steplbl">minutes</div></div>
      <button class="stepbtn" data-act="setupField" data-f="amrap" data-d="1">+</button></div></div>
    <button class="big" data-act="startAmrapSetup">START ${sv.amrap}-MIN AMRAP</button>
    <div class="wl">screen stays awake while the timer runs</div></div>`;
  if (u.timerMode === "rest" && !t) return `<div class="page">
    <button class="back" data-act="exitTimer">← back</button>
    <div class="timerfull" style="min-height:40vh"><div class="clock">REST</div>
      <div class="flex" style="width:100%">${[60, 90, 120].map((s) => `<button class="big" data-act="startRest" data-s="${s}">${s}s</button>`).join("")}</div></div></div>`;
  if (t) {
    const cd = t.phase === "countdown", tr = t.phase === "transition", done = t.phase === "done";
    const restish = tr || t.phase === "rest" || t.kind === "rest";
    const mode = done ? "done" : cd ? "ready" : restish ? "resting" : t.kind === "amrap" ? "amrap" : "working";
    let label;
    if (cd) label = "GET READY";
    else if (t.kind === "interval") label = `${done ? "DONE" : t.phase.toUpperCase()} · ROUND ${Math.min(t.round, t.rounds)}/${t.rounds}`;
    else if (t.kind === "amrap") label = `${done ? "TIME" : "AMRAP"} · ${t.count} ROUNDS`;
    else if (t.kind === "stepchain") label = done ? "SEQUENCE DONE" : tr ? `NEXT: ${(t.chain[t.pos]?.block.label || "").toUpperCase()}` : `${(t.chain[t.pos]?.block.label || "STEP").toUpperCase()} · ${t.pos + 1}/${t.chain.length}`;
    else label = "REST";
    return `<div class="timerfull t-${mode} ${t.paused ? "paused" : ""}">
      <div class="phase">${esc(label)}</div>
      <div class="ringwrap">
        <svg viewBox="0 0 240 240" class="ring" aria-hidden="true">
          <circle cx="120" cy="120" r="108" class="ringtrack"/>
          <circle cx="120" cy="120" r="108" class="ringfill" id="ring" stroke-dasharray="${RING_C.toFixed(1)}" stroke-dashoffset="${ringOffset(t).toFixed(1)}" transform="rotate(-90 120 120)"/>
        </svg>
        <div class="ringcore"><div class="clock" id="clock">${done ? "✓" : fmt(Math.ceil(t.left))}</div>
        ${t.paused ? `<div class="pausedbadge">PAUSED</div>` : ""}</div>
      </div>
      ${t.kind === "amrap" && t.phase === "run" && !t.paused ? `<button class="big huge" data-act="amrapRound">ROUND ${t.count + 1} DONE</button>` : ""}
      ${!done && t.kind !== "rest" ? `<button class="pausebtn" data-act="pauseTimer">${t.paused ? "RESUME" : "PAUSE"}</button>` : ""}
      <button class="big ${done ? "" : "quiet"}" data-act="exitTimer">${done ? "FINISH" : "ABANDON"}</button>
      ${t.kind === "amrap" && S.session.rounds.length ? `<div class="splits">${S.session.rounds.map((r) => `R${r.n} @ ${fmt(r.at)}`).join(" · ")}</div>` : ""}
    </div>`;
  }
  return `<div class="page">
    <p class="hint">Run intervals live on the Garmin. These are for the gym floor. A rest timer also starts by itself after each logged set.</p>
    ${[["interval", "Intervals", "work / rest × rounds", "working"], ["amrap", "AMRAP", "countdown + round counter", "amrap"], ["rest", "Rest", "60 / 90 / 120 between sets", "resting"]].map(([id, name, sub, mode]) => `
      <button class="tile t-${mode}" data-act="timers" data-m="${id}"><span class="tilename">${name}</span><span class="msub">${sub}</span><span class="tilego">›</span></button>`).join("")}
  </div>`;
}

/* ── FINISH ── */
export function vFinish() {
  const u = S.ui, s = S.session;
  if (u.finishReport) return `<div class="page">
    <p class="hint">Synced sessions land in the repo automatically. Copy below only as backup or if sync failed.</p>
    <textarea class="report" readonly>${esc(u.finishReport)}</textarea>
    <button class="big" data-act="copyReport">COPY REPORT</button>
    <button class="big quiet" data-act="closeReport">DONE</button></div>`;
  const byId = {};
  s.sets.forEach((x) => (byId[x.id] = byId[x.id] || []).push(x));
  const backBtn = (id, label, col) => `<button class="big backbtn ${s.back === id ? "on" : ""}" style="${s.back === id ? `background:${col};color:#0A0E13` : ""}" data-act="finBack" data-b="${id}">${label}</button>`;
  const editing = u.editing;
  const pday = S.plan?.days?.[s.date];
  const chk = pday && hasContent(s) ? planCheck(pday, [s], s.date, S.blockState.movements) : null;
  const vs = chk ? `<div class="small">Planned vs done · ${esc(pday.title || "")}</div>
    <div class="vs st-${chk.status}">
      <div class="vshead"><b>${STATUS_LABEL[chk.status]}</b><span>${[chk.planned_sets ? `${chk.done_sets}/${chk.planned_sets} sets` : "", chk.planned_steps ? `${chk.done_steps}/${chk.planned_steps} steps` : ""].filter(Boolean).join(" · ")}</span></div>
      ${chk.lifts.map((l) => `<div class="vsrow st-${l.status}"><span class="vsdot"></span><span class="vsname">${esc(l.name)}</span><span class="vsn">${l.done}/${l.planned}${l.plan_kg != null && l.top_kg != null && l.top_kg !== l.plan_kg ? ` · ${l.top_kg} of ${l.plan_kg} kg` : ""}</span></div>`).join("")}
      ${chk.extra.length ? `<div class="vsrow"><span class="vsdot"></span><span class="vsname dim">Off-plan: ${esc(chk.extra.map((id) => (s.sets.find((x) => x.id === id) || {}).name || id).join(", "))}</span></div>` : ""}
    </div>` : "";
  return `<div class="page">
    ${s.date !== localISO() && hasContent(s) ? `<div class="banner soft">This session is dated ${prettyDate(s.date)}.</div>` : ""}
    ${vs}
    <div class="small">This session · ${s.sets.length} sets · ${s.steps.length} steps · ${s.rounds.length} rounds</div>
    ${Object.entries(byId).map(([id, sets]) => `<div class="hist"><div class="mname" style="font-size:15px">${esc(sets[0].name)}</div>
      <div class="setchips">${sets.map(setChip).join("")}</div>
      ${editing && sets.some((x) => x.t === editing.t) ? setEditor({ step: (S.blockState.movements.find((m) => m.id === id) || {}).step || (sets[0].kg < 10 ? 0.5 : 2.5) }) : ""}</div>`).join("") || `<p class="hint">No sets logged.</p>`}
    <div class="small">Session RPE</div>
    <div class="rperow">${btns([4, 5, 6, 7, 8, 9, 10], "finRpe", (n) => (s.rpe === n ? effClass(n) : ""))}</div>
    <div class="small">Back status</div>
    <div class="flex">${backBtn("fine", "FINE", "var(--go)")}${backBtn("grumble", "GRUMBLE", "var(--rest)")}${backBtn("stop", "STOPPED ME", "var(--danger)")}</div>
    <div class="small">Notes</div>
    <textarea placeholder="swaps, niggles, anything moved" data-input="finNotes">${esc(s.notes)}</textarea>
    <button class="big" ${s.rpe && s.back ? "" : "disabled"} data-act="saveSession">SAVE SESSION</button>
  </div>`;
}

/* ── LOG ── */
function sessionDetail(h) {
  const byId = {};
  (h.sets || []).forEach((x) => (byId[x.id] = byId[x.id] || []).push(x));
  return `<div class="detail">
    ${Object.values(byId).map((sets) => `<div class="drow"><b>${esc(sets[0].name)}</b>${sets.map((s) => `${s.kg}×${s.reps}${s.rpe != null ? ` e${s.rpe}` : ""}${s.sym != null ? ` s${s.sym}` : ""}${s.m ? ` ${s.m}m` : ""}${s.secs ? ` ${fmt(s.secs)}` : ""}`).join(" · ")}</div>`).join("")}
    ${(h.steps || []).length ? `<div class="drow"><b>Steps</b>${h.steps.map((x) => `✓ ${esc(x.label)}${x.rpe ? ` e${x.rpe}` : ""}${x.sym != null ? ` s${x.sym}` : ""}`).join("<br>")}</div>` : ""}
    ${(h.rounds || []).length ? `<div class="drow"><b>AMRAP</b>${h.rounds.map((r) => `R${r.n}@${fmt(r.at)}`).join(", ")}</div>` : ""}
    ${(h.pauses || []).length ? `<div class="drow"><b>Pauses</b>${h.pauses.map((p) => `${esc(p.label)} ${p.totalS}s`).join("; ")}</div>` : ""}
    ${h.notes ? `<div class="drow"><b>Notes</b>${esc(h.notes)}</div>` : ""}
  </div>`;
}

export function vLog() {
  const seg = `<div class="seg"><button class="${S.ui.logView !== "lift" ? "on" : ""}" data-act="logView" data-v="sessions">Sessions</button><button class="${S.ui.logView === "lift" ? "on" : ""}" data-act="logView" data-v="lift">By lift</button></div>`;
  if (S.ui.logView === "lift") return `<div class="page">${seg}${vByLift()}</div>`;
  const col = { fine: "var(--go)", grumble: "var(--rest)", stop: "var(--danger)" };
  const pending = S.history.filter((h) => !h.synced).length;
  const all = allSessions();
  const trend = symptomTrend(all, 30);
  const pts = trend.map((p) => ({ label: prettyDate(p.date, { day: "numeric", month: "short" }), y: p.y, text: `${prettyDate(p.date)} · max symptom ${p.y} (${p.n} spinal entries)` }));
  const shown = all.slice(0, S.ui.logLimit || 40);
  return `<div class="page">
    ${seg}
    ${pending ? `<button class="big quiet" data-act="syncNow">SYNC ${pending} PENDING SESSION${pending > 1 ? "S" : ""}</button><p class="hint">${esc(S.ui.syncMsg)}</p>` : ""}
    <div class="small">Back · max symptom per session, 30 days</div>
    ${lineChart(pts, { id: "sym", tip: S.ui.chartTip.sym, yMin: 0, yMax: 5, threshold: { y: 2, label: "stop above 2" }, title: "max symptom per session", fmtY: (v) => v })}
    <div class="small">Sessions ${S.remote.at ? "" : `<button class="link" data-act="pullRepo">pull older from repo</button>`}</div>
    ${all.length === 0 ? `<p class="hint">No sessions yet.</p>` : ""}
    ${shown.map((h) => {
      const k = (typeof h.finished === "string" ? h.finished : h.file) || h.date;
      const open = S.ui.logOpen[k];
      const maxSym = Math.max(-1, ...[...(h.sets || []), ...(h.steps || [])].filter((x) => x.sym != null).map((x) => +x.sym));
      // Saved verdict first; older sessions are checked against the cached plan if it still has that day.
      const st0 = h.plan_check?.status || (S.plan?.days?.[h.date] ? planCheck(S.plan.days[h.date], [h], h.date, S.blockState.movements).status : "");
      const st = STATUS_LABEL[st0] ? st0 : "";
      return `<button class="hist logcard" data-act="logToggle" data-k="${esc(k)}">
        <div class="histhead"><span class="mname" style="font-size:15px">${prettyDate(h.date, { weekday: "short", day: "numeric", month: "short" })} ${h.fromRepo ? "" : h.synced ? "✓" : "⏳"}${st ? ` <span class="stpill st-${st}">${STATUS_LABEL[st]}</span>` : ""}</span>
          <span class="mono" style="color:${col[h.back] || "var(--mut)"}">RPE ${h.rpe ?? "—"} · ${esc(h.back ?? "—")}</span></div>
        <div class="msub">${(h.sets || []).length} sets${h.steps?.length ? ` · ${h.steps.length} steps` : ""}${h.rounds?.length ? ` · ${h.rounds.length} rounds` : ""}${maxSym >= 0 ? ` · max sym ${maxSym}` : ""}${h.fromRepo ? " · repo" : ""}</div>
        ${open ? sessionDetail(h) : ""}</button>`;
    }).join("")}
    ${all.length > shown.length ? `<button class="big quiet" data-act="logMore">SHOW MORE</button>` : ""}
    ${S.history.length ? `<button class="back" data-act="exportAll">⬇ export backup (JSON)</button>
      <button class="back danger" data-act="wipe">clear history on this phone</button>` : ""}
  </div>`;
}

/* ── chrome ── */
export function restBar() {
  const rb = S.restBar;
  if (!rb) return "";
  return `<div class="restbar"><div class="restfill" id="restfill" style="width:${(rb.left / rb.total) * 100}%"></div>
    <span class="restlbl">REST</span><span class="restclock" id="restclock">${fmt(Math.ceil(rb.left))}</span>
    <button class="restbtn" data-act="restAdd">+30s</button><button class="restbtn" data-act="restSkip">skip</button></div>`;
}

export function keypad() {
  const k = S.ui.keypad;
  if (!k) return "";
  // Time is typed microwave-style: digits fill from the right, "145" = 1:45.
  const secsShow = k.f === "secs" ? (() => { const d = k.buf.padStart(3, "0"); return `${+d.slice(0, -2)}:${d.slice(-2)}`; })() : k.buf || "0";
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", k.f === "kg" ? "." : "", "0", "⌫"];
  return `<div class="kpwrap" data-act="kpCancel"><div class="kp" data-act="noop">
    <div class="kplabel">${esc(k.label || k.f)}</div>
    <div class="kpval">${esc(secsShow)}</div>
    <div class="kpgrid">${keys.map((x) => x ? `<button class="kpkey" data-act="kp" data-k="${x}">${x}</button>` : `<span></span>`).join("")}</div>
    <div class="flex"><button class="big quiet" data-act="kpCancel">CANCEL</button><button class="big" data-act="kpOk">OK</button></div>
  </div></div>`;
}
