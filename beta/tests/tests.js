/* Self-tests for the pure modules. Open tests/ in any browser; touches no app data. */
import { localISO, addDays, mondayOf, e1rm, kgStep, fmt } from "../js/util.js";
import { expandRoutines, assignBlockIds, mergeMovements, prescription, trimPlan, chipDates } from "../js/plan.js";
import { newSession, addSet, editSet, deleteSet, toggleStep, findStep, isStale, ensureToday, sessionMinutes, buildReport, sessionPath, legacyPath, DEBOUNCE_MS } from "../js/session.js";
import { mergeHistory, liftHistory, suggestNext, symptomTrend, describeSets } from "../js/history.js";
import { amrapElapsed } from "../js/timers.js";
import { planCheck, diffPlans, readinessView, stationId } from "../js/insights.js";
import { SEED, initialLibrary, liftCatalog, newLiftId, liftsWithHistory } from "../js/lifts.js";

const results = [];
function test(name, fn) {
  try { fn(); results.push([true, name]); }
  catch (e) { results.push([false, name, e.message]); }
}
const eq = (a, b, msg = "") => {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error(`${msg} expected ${B}, got ${A}`);
};
const ok = (v, msg = "assertion failed") => { if (!v) throw new Error(msg); };

/* ── dates ── */
test("localISO uses local time, not UTC (00:30 BST stays on its own day)", () => {
  eq(localISO(new Date(2026, 5, 1, 0, 30)), "2026-06-01");
  eq(localISO(new Date(2026, 11, 31, 23, 59)), "2026-12-31");
});
test("addDays crosses DST changes and month ends", () => {
  eq(addDays("2026-03-28", 1), "2026-03-29");
  eq(addDays("2026-03-29", 1), "2026-03-30");
  eq(addDays("2026-10-25", -1), "2026-10-24");
  eq(addDays("2026-12-31", 1), "2027-01-01");
});
test("mondayOf", () => {
  eq(mondayOf("2026-12-17"), "2026-12-14");
  eq(mondayOf("2026-12-14"), "2026-12-14");
  eq(mondayOf("2026-12-20"), "2026-12-14");
});
test("chipDates: this Monday to +13 days, sorted", () => {
  const p = { days: { "2026-12-27": {}, "2026-12-13": {}, "2026-12-14": {}, "2026-12-28": {}, "2026-12-17": {} } };
  eq(chipDates(p, "2026-12-17"), ["2026-12-14", "2026-12-17", "2026-12-27"]);
});

/* ── plan ── */
const planFixture = () => ({
  week: "W", days: {
    "2026-12-15": { title: "Lower", blocks: [
      { type: "note", text: "Hello" },
      { type: "routine", ref: "prerun" },
      { type: "step", label: "Warm-up", secs: 480 },
      { type: "movement", id: "dlmachine" },
      { type: "mystery", foo: 1 },
    ] },
  },
  routines: { prerun: [{ type: "step", label: "Leg swings", secs: 60 }, { type: "step", label: "Leg swings", secs: 60 }] },
  movements: [{ id: "dlmachine", name: "DL machine", kg: 80, reps: 8, sets: 3, spinal: true, step: 5 }],
});
test("expandRoutines inlines routine steps with grp and does not mutate input", () => {
  const raw = planFixture();
  const before = JSON.stringify(raw);
  const p = expandRoutines(raw);
  eq(JSON.stringify(raw), before, "input mutated");
  const b = p.days["2026-12-15"].blocks;
  eq(b.map((x) => x.type), ["note", "step", "step", "step", "movement", "mystery"]);
  eq(b[1].grp, "prerun");
});
test("block ids are unique and survive inserting a block earlier in the day", () => {
  const p1 = expandRoutines(planFixture());
  const ids1 = p1.days["2026-12-15"].blocks.map((x) => x.bid);
  eq(new Set(ids1).size, ids1.length, "ids not unique");
  const raw2 = planFixture();
  raw2.days["2026-12-15"].blocks.unshift({ type: "note", text: "Coach edit at lunch" }, { type: "step", label: "New thing" });
  const p2 = expandRoutines(raw2);
  const warm1 = p1.days["2026-12-15"].blocks.find((x) => x.label === "Warm-up").bid;
  const warm2 = p2.days["2026-12-15"].blocks.find((x) => x.label === "Warm-up").bid;
  eq(warm1, warm2);
});
test("a plan-supplied bid wins", () => {
  const b = assignBlockIds([{ type: "step", label: "x", bid: "custom" }]);
  eq(b[0].bid, "custom");
});
test("re-expanding an already-expanded (old-app cached) plan keeps the same ids", () => {
  const once = expandRoutines(planFixture());
  const stripped = JSON.parse(JSON.stringify(once));
  for (const b of stripped.days["2026-12-15"].blocks) delete b.bid;
  const again = expandRoutines(stripped);
  eq(again.days["2026-12-15"].blocks.map((x) => x.bid), once.days["2026-12-15"].blocks.map((x) => x.bid));
});
test("mergeMovements: plan wins on name/reps/sets/spinal/step, phone kg wins, new ids added", () => {
  const stored = [{ id: "a", name: "Old", kg: 26, reps: 8, sets: 3, spinal: false }];
  const r = mergeMovements(stored, [{ id: "a", name: "New", kg: 20, reps: 6, sets: 4, spinal: true, step: 2 }, { id: "b", name: "B", kg: 10, reps: 5, sets: 2 }]);
  eq(r.movements[0], { id: "a", name: "New", kg: 26, reps: 6, sets: 4, spinal: true, step: 2 });
  eq(r.movements[1].id, "b");
  eq(r.movements[1].kg, 10);
  ok(r.changed);
  eq(stored[0].name, "Old", "input mutated");
  eq(mergeMovements(r.movements, [{ id: "a", name: "New" }]).changed, false);
});
test("prescription: block fields win, library fills gaps", () => {
  const m = { sets: 3, reps: 8, kg: 22 };
  eq(prescription({ type: "movement", id: "x" }, m), { sets: 3, reps: 8, kg: undefined, effort: null, rest: undefined, fromDay: false });
  eq(prescription({ type: "movement", id: "x", sets: 3, reps: 5, kg: 26, effort: "6-7", rest: 120 }, m), { sets: 3, reps: 5, kg: 26, effort: "6-7", rest: 120, fromDay: true });
});
test("trimPlan keeps recent days only", () => {
  eq(Object.keys(trimPlan({ days: { "2026-07-01": {}, "2026-12-10": {}, "2026-12-20": {} } }, "2026-12-03").days), ["2026-12-10", "2026-12-20"]);
});

/* ── session ── */
test("addSet ignores the same movement within 3 s (double tap), allows after", () => {
  const s = newSession("2026-12-15");
  ok(addSet(s, { id: "a", kg: 1, reps: 1 }, 1000).ok);
  eq(addSet(s, { id: "a", kg: 1, reps: 1 }, 1000 + DEBOUNCE_MS - 1).ok, false);
  ok(addSet(s, { id: "b", kg: 1, reps: 1 }, 1500).ok, "other movement blocked");
  ok(addSet(s, { id: "a", kg: 1, reps: 1 }, 1000 + DEBOUNCE_MS).ok);
  eq(s.sets.length, 3);
});
test("editSet marks edited, deleteSet removes", () => {
  const s = newSession("2026-12-15");
  addSet(s, { id: "a", kg: 20, reps: 8 }, 1);
  editSet(s, 0, { kg: 22 });
  eq([s.sets[0].kg, s.sets[0].edited], [22, true]);
  deleteSet(s, 0);
  eq(s.sets.length, 0);
});
test("steps: keyed by block id, legacy date:index keys still match", () => {
  const s = newSession("2026-12-15");
  const b = { type: "step", label: "Warm", secs: 480, bid: "step:warm" };
  const rec = toggleStep(s, "2026-12-15", b, 2, 5);
  eq(rec, { key: "2026-12-15:2", label: "Warm", spinal: false, rpe: null, sym: null, t: 5, block_id: "step:warm", secs: 480 });
  ok(findStep(s, "2026-12-15", "step:warm", 7), "should match by id even when the index moved");
  ok(!findStep(s, "2026-12-16", "step:warm", 2), "other day must not match");
  s.steps = [{ key: "2026-12-15:2", label: "old", spinal: false, rpe: null, sym: null, t: 1 }];
  ok(findStep(s, "2026-12-15", "anything", 2), "legacy key");
});
test("isStale / ensureToday", () => {
  const s = newSession("2026-12-16");
  eq(isStale(s, "2026-12-17"), false, "empty is never stale");
  ensureToday(s, "2026-12-17");
  eq(s.date, "2026-12-17");
  s.sets.push({ id: "a", t: 1 });
  s.date = "2026-12-16";
  eq(isStale(s, "2026-12-17"), true);
  ensureToday(s, "2026-12-17");
  eq(s.date, "2026-12-16", "a session with content keeps its date");
});
test("sessionMinutes from first activity to finish, falls back to step secs", () => {
  const t0 = Date.parse("2026-12-15T18:00:00Z");
  eq(sessionMinutes({ sets: [{ t: t0 }], steps: [], finished: "2026-12-15T19:05:00Z" }), 65);
  eq(sessionMinutes({ sets: [], steps: [{ secs: 600, t: 0 }], finished: true }), 10);
  eq(sessionMinutes({ sets: [], steps: [], finished: "x" }), null);
});
test("report keeps the contract layout", () => {
  const r = buildReport({ date: "2026-12-15", rpe: 6, back: "fine", steps: [], sets: [{ name: "DL", kg: 80, reps: 8, rpe: 7, sym: 0, spinal: true }, { name: "Sled", kg: 152, reps: 1, rpe: 8, sym: null, spinal: false, m: 50, secs: 45 }], rounds: [], pauses: [], notes: "" });
  eq(r.split("\n"), ["SESSION REPORT — 2026-12-15", "Session RPE: 6 · Back: fine", "Sets:", "  DL: 80kg × 8 @ eff 7 sym 0 ▲", "  Sled: 152kg × 1 @ eff 8 · 50 m · 0:45"]);
});
test("session filenames are unique within a minute and keep the date prefix", () => {
  const d = new Date(2026, 11, 15, 18, 41, 7);
  eq(sessionPath(d, "ab12"), "data/sessions/2026-12-15-18-41-07-ab12.json");
  ok(sessionPath(d) !== sessionPath(d), "two saves in one second still differ");
  eq(legacyPath("2026-12-15T18:41:33.000Z"), "data/sessions/2026-12-15-18-41.json");
});

/* ── history ── */
const H = [
  { date: "2026-12-15", finished: "2026-12-15T19:00:00Z", synced: true, sets: [{ id: "a", kg: 20, reps: 8, rpe: 6, sym: 0, spinal: true, t: 3 }, { id: "a", kg: 20, reps: 8, rpe: 6, sym: 0, spinal: true, t: 4 }] },
  { date: "2026-12-10", finished: "2026-12-10T19:00:00Z", synced: true, sets: [{ id: "a", kg: 17.5, reps: 8, rpe: 7, sym: 2, spinal: true, t: 1 }] },
];
test("mergeHistory: synced local replaced by repo copy, unsynced local wins, extra repo added", () => {
  const remote = [
    { date: "2026-12-15", finished: "2026-12-15T19:00:00Z", sets: [{ id: "a", kg: 20, reps: 8, t: 3 }] }, // cleaned in repo
    { date: "2026-11-01", finished: true, file: "data/sessions/x.json", sets: [] },
  ];
  const local = [...H, { date: "2026-12-16", finished: "2026-12-16T19:00:00Z", synced: false, sets: [] }];
  const m = mergeHistory(local, remote);
  eq(m.map((h) => h.date), ["2026-12-16", "2026-12-15", "2026-12-10", "2026-11-01"]);
  eq(m[1].sets.length, 1, "repo copy should win for a synced session");
  ok(m[1].fromRepo && m[3].fromRepo && !m[0].fromRepo);
});
test("suggestNext: +step only when all eff ≤6 and sym 0", () => {
  const m = { spinal: true, step: 2.5 };
  eq(suggestNext(H[0].sets, m).kg, 22.5);
  eq(suggestNext(H[1].sets, m).kg, 17.5);
  eq(suggestNext([{ kg: 20, reps: 8, rpe: null }], m).kg, 20);
  eq(suggestNext([{ kg: 8, reps: 8, rpe: 5, sym: null }], { spinal: false }).kg, 8.5);
});
test("liftHistory, describeSets, e1rm", () => {
  eq(liftHistory(H, "a").length, 2);
  eq(describeSets(H[0].sets), "2 × 8 @ 20 kg · eff 6/6");
  eq(e1rm(100, 1), 100);
  eq(e1rm(100, 10), 133.33);
  eq(kgStep({}, 8), 0.5);
  eq(kgStep({}, 26), 2.5);
  eq(kgStep({ step: 2 }, 26), 2);
});
test("symptomTrend: worst spinal symptom per date within the window", () => {
  const t = symptomTrend([...H, { date: "2026-10-01", sets: [{ spinal: true, sym: 4 }] }], 30, "2026-12-17");
  eq(t.map((p) => [p.date, p.y]), [["2026-12-10", 2], ["2026-12-15", 0]]);
});

/* ── timers ── */
test("AMRAP splits exclude pause time", () => {
  eq(amrapElapsed({ startedAt: 0, pauseMs: 20000 }, 100000), 80);
  eq(amrapElapsed({ startedAt: 0, pauseMs: 0, paused: true, pausedAt: 90000 }, 100000), 90);
  eq(fmt(80), "1:20");
});


/* ── planned vs done ── */
const dayFx = () => expandRoutines({ days: { "2026-12-18": { title: "Lower", blocks: [
  { type: "note", text: "x" },
  { type: "step", label: "Warm-up", secs: 300 },
  { type: "movement", id: "dl", sets: 3, reps: 5, kg: 80 },
  { type: "station", label: "Sled Push", sets: 2, m: 25, kg: 150 },
] } } }).days["2026-12-18"];
const MV = [{ id: "dl", name: "Deadlift", kg: 80, reps: 5, sets: 3, spinal: true }];
const S1 = (sets, steps = [], extra = {}) => ({ date: "2026-12-18", sets, steps, rounds: [], ...extra });
const dl = (kg, sym = 0) => ({ id: "dl", kg, reps: 5, rpe: 7, sym, spinal: true });
test("planCheck: everything as prescribed is done", () => {
  const day = dayFx();
  const warm = day.blocks.find((b) => b.label === "Warm-up");
  const c = planCheck(day, [S1([dl(80), dl(80), dl(80), { id: "sledpush", kg: 150 }, { id: "sledpush", kg: 150 }], [{ key: "2026-12-18:1", block_id: warm.bid, label: "Warm-up" }])], "2026-12-18", MV);
  eq([c.status, c.planned_sets, c.done_sets, c.planned_steps, c.done_steps], ["done", 5, 5, 1, 1]);
  eq(c.lifts.map((l) => l.status), ["done", "done"]);
  eq(stationId({ label: "Sled Push" }), "sledpush");
});
test("planCheck: fewer sets or lighter than plan is modified; sym 3 is stopped; nothing is missed", () => {
  const day = dayFx();
  eq(planCheck(day, [S1([dl(80), dl(80)])], "2026-12-18", MV).status, "partial");
  const light = planCheck(day, [S1([dl(75), dl(75), dl(75)])], "2026-12-18", MV);
  eq(light.lifts[0].status, "partial");
  eq(light.lifts[0].top_kg, 75);
  eq(planCheck(day, [S1([dl(80), dl(80, 3)])], "2026-12-18", MV).status, "stopped");
  eq(planCheck(day, [S1([dl(80)], [], { back: "stop" })], "2026-12-18", MV).status, "stopped");
  eq(planCheck(day, [], "2026-12-18", MV).status, "missed");
  const allLifts = [dl(80), dl(80), dl(80), { id: "sledpush", kg: 150 }, { id: "sledpush", kg: 150 }];
  eq(planCheck(day, [S1(allLifts)], "2026-12-18", MV).status, "done", "unticked warm-up step must not downgrade a lifting day");
  const runDay = expandRoutines({ days: { d: { blocks: [{ type: "step", label: "Run", bid: "r" }, { type: "step", label: "Strides", bid: "s" }] } } }).days.d;
  eq(planCheck(runDay, [S1([], [{ key: "2026-12-18:0", block_id: "r", label: "Run" }])], "2026-12-18", MV).status, "partial");
});
test("planCheck pools split sessions and lists off-plan lifts", () => {
  const c = planCheck(dayFx(), [S1([dl(80), dl(80)]), S1([dl(80), { id: "curl", kg: 10 }])], "2026-12-18", MV);
  eq(c.lifts[0].done, 3);
  eq(c.extra, ["curl"]);
});

/* ── plan refresh diff ── */
test("diffPlans: changed prescription, added and removed blocks, title, by stable id", () => {
  const raw = () => ({ days: { "2026-12-18": { title: "Lower", blocks: [{ type: "movement", id: "dl", sets: 3, reps: 6 }, { type: "station", label: "Wall Ball", reps: 20 }, { type: "note", text: "a" }] }, "2026-12-01": { title: "old", blocks: [] } } });
  const a = expandRoutines(raw());
  const r2 = raw();
  r2.days["2026-12-18"].title = "Lower (short)";
  r2.days["2026-12-18"].blocks = [{ type: "step", label: "Extra warm-up" }, { type: "movement", id: "dl", sets: 3, reps: 5 }, { type: "note", text: "b" }, { type: "station", label: "Sled Push", m: 25 }];
  r2.days["2026-12-01"].title = "changed but out of window";
  const d = diffPlans(a, expandRoutines(r2), "2026-12-18", "2026-12-25", MV);
  eq(d.length, 1);
  eq(d[0].items, ["Title: Lower → Lower (short)", "Added Extra warm-up", "Deadlift: 3×6 → 3×5", "Coach note updated", "Added Sled Push (25 m)", "Removed Wall Ball"]);
  eq(diffPlans(a, expandRoutines(raw()), "2026-12-18", "2026-12-25", MV), [], "identical plans");
});

/* ── readiness ── */
test("readinessView reads the coach's daily file: verdict, headline, flags from checks", () => {
  eq(readinessView(null), null);
  const v = readinessView({ date: "2026-12-18", generated_at: "2026-12-18T07:27:48Z", hrv_ms: 57, hrv_7d_avg_ms: 57.9, rhr_bpm: 49, sleep_min: 373, sleep_score: 71, verdict: "hold", headline: "Hold: easy work as planned", reasons: ["2 nights under 6 h"], checks: { hrv_below_45: false, rhr_50_or_more: false, two_plus_nights_under_6h: true }, context: null });
  eq([v.hrv, v.hrvAvg, v.rhr, v.sleepMin, v.sleepScore, v.verdict, v.tone], [57, 57.9, 49, 373, 71, "hold", "warn"]);
  eq([v.flags.hrvLow, v.flags.rhrHigh, v.flags.sleepLow], [false, false, true]);
  eq([v.headline, v.reasons, v.context], ["Hold: easy work as planned", ["2 nights under 6 h"], ""]);
  ok(/^\d\d:\d\d$/.test(v.at), "time of day");
  eq(readinessView({ verdict: "shorten", hrv_ms: 42 }).tone, "bad");
  eq(readinessView({ verdict: "go", hrv_ms: 60, rhr_bpm: 46, sleep_min: 450 }).tone, "ok");
});

/* ── lift library ── */
test("initialLibrary: stored lifts always win; seed only with nothing stored and no plan", () => {
  const stored = { movements: [{ id: "x", name: "X", kg: 5 }], notes: { x: "n" } };
  eq(initialLibrary(stored, false), { lib: stored, seeded: false });
  eq(initialLibrary(stored, true).lib.movements.length, 1);
  eq(initialLibrary(null, true), { lib: { movements: [] }, seeded: false });
  eq(initialLibrary({ movements: [], notes: { a: "b" } }, true).lib, { movements: [], notes: { a: "b" } });
  const s = initialLibrary(null, false);
  eq([s.seeded, s.lib.movements.length], [true, SEED.length]);
  s.lib.movements[0].kg = 999;
  ok(SEED[0].kg !== 999, "seed copied, not shared");
});
test("liftCatalog: plan lifts first, then logged in the last 42 days, then the rest by name", () => {
  const library = ["a", "b", "c", "d", "e"].map((id) => ({ id, name: id.toUpperCase() }));
  const sessions = [
    { date: "2026-12-10", sets: [{ id: "d" }, { id: "a" }] },
    { date: "2026-12-16", sets: [{ id: "c" }, { id: "ghost" }] },
    { date: "2026-10-01", sets: [{ id: "e" }] }, // older than 42 days
  ];
  const c = liftCatalog({ library, planIds: ["b", "a", "zz"], sessions, today: "2026-12-18" });
  eq(c.plan.map((m) => m.id), ["b", "a"]);
  eq(c.recent.map((m) => m.id), ["c", "d"]);
  eq(c.rest.map((m) => m.id), ["e"]);
});
test("newLiftId: slug from the name, never reusing an id (old ids live in past session files)", () => {
  eq(newLiftId("Cable Fly", []), "cablefly");
  eq(newLiftId("Cable Fly", ["cablefly", "cablefly2"]), "cablefly3");
  eq(newLiftId("!!", []), "lift");
});
test("liftsWithHistory: every logged lift, most recent first, sessions counted once", () => {
  const l = liftsWithHistory([
    { date: "2026-12-10", sets: [{ id: "a", name: "A" }, { id: "a", name: "A" }] },
    { date: "2026-12-16", sets: [{ id: "b", name: "B" }, { id: "a", name: "A" }] },
  ]);
  eq(l, [{ id: "b", name: "B", last: "2026-12-16", sessions: 1 }, { id: "a", name: "A", last: "2026-12-16", sessions: 2 }]);
});
test("planCheck: a lift added with + Add lift is an extra, even if the same lift is planned", () => {
  const day = dayFx();
  const c = planCheck(day, [S1([dl(80), dl(80), dl(80), { id: "sledpush", kg: 150 }, { id: "sledpush", kg: 150 }, { id: "curl", kg: 10, unplanned: true }, { ...dl(60), unplanned: true }])], "2026-12-18", MV);
  eq(c.status, "done");
  eq(c.lifts[0].done, 3, "unplanned DL sets don't count toward the planned DL");
  eq(c.extra, ["curl", "dl"]);
  const onlyExtra = planCheck(day, [S1([{ id: "curl", kg: 10, unplanned: true }])], "2026-12-18", MV);
  eq([onlyExtra.status, onlyExtra.extra], ["partial", ["curl"]]);
});
/* ── report ── */
const pass = results.filter((r) => r[0]).length;
document.getElementById("sum").innerHTML = `<b class="${pass === results.length ? "ok" : "bad"}">${pass}/${results.length} passed</b>`;
document.getElementById("out").innerHTML = results.map(([p, n, why]) => `<div class="${p ? "ok" : "bad"}">${p ? "✓" : "✗"} ${n}</div>${why ? `<pre>${why.replace(/</g, "&lt;")}</pre>` : ""}`).join("");
window.__results = { pass, total: results.length, fails: results.filter((r) => !r[0]) };
