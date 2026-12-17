/* Plan handling. data/plan.json is written by Claude; every rule here is
   read-only and additive: unknown fields and block types are ignored. */
import { localISO, addDays } from "./util.js";

const slug = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** What a block "is", independent of its position in the day. */
function blockSignature(b) {
  if (!b || typeof b !== "object") return "x";
  switch (b.type) {
    case "movement": return "mv:" + b.id;
    case "station": return "st:" + (b.id || slug(b.label));
    case "note": return "note:" + slug(String(b.text || "").slice(0, 30));
    default: return (b.type || "x") + ":" + slug(b.label || b.ref || "");
  }
}

/**
 * Give every block a stable `bid`. A plan-supplied `bid` wins; otherwise the id
 * comes from the block's content (type + label/id) plus an occurrence counter,
 * so inserting or moving other blocks during the day never re-points a tick.
 * Mutates and returns the blocks array.
 */
export function assignBlockIds(blocks, prefix = "") {
  const seen = {};
  for (const b of blocks) {
    if (!b || typeof b !== "object") continue;
    if (b.bid) continue;
    // A cached plan from the old app is already expanded: its routine steps
    // carry grp, so they get the same prefix a fresh expansion would give.
    const sig = (prefix || (b.grp ? b.grp + "/" : "")) + blockSignature(b);
    const n = (seen[sig] = (seen[sig] ?? -1) + 1);
    b.bid = n ? `${sig}#${n}` : sig;
  }
  return blocks;
}

/**
 * Replace each {"type":"routine","ref":"x"} block with copies of plan.routines.x,
 * tagged grp = ref, and assign stable ids. Returns a new plan object; the input
 * is not mutated (it may be the cached copy).
 */
export function expandRoutines(p) {
  if (!p || typeof p !== "object" || !p.days) return p;
  const out = { ...p, days: {} };
  for (const [d, day] of Object.entries(p.days)) {
    if (!day || !Array.isArray(day.blocks)) { out.days[d] = day; continue; }
    const blocks = [];
    const routineSeen = {};
    for (const b of day.blocks) {
      if (b && b.type === "routine") {
        const r = p.routines?.[b.ref];
        if (!Array.isArray(r)) continue;
        const k = (routineSeen[b.ref] = (routineSeen[b.ref] ?? -1) + 1);
        const steps = r.map((s) => ({ ...s, grp: b.ref }));
        assignBlockIds(steps, `${b.ref}${k ? "#" + k : ""}/`);
        blocks.push(...steps);
      } else if (b && typeof b === "object") blocks.push({ ...b });
    }
    assignBlockIds(blocks);
    out.days[d] = { ...day, blocks };
  }
  return out;
}

/**
 * Keep only days from `keepFrom` onwards for the cached copy (the repo file
 * keeps its full history; the phone doesn't need July).
 */
export function trimPlan(p, keepFrom) {
  if (!p || !p.days) return p;
  const days = {};
  for (const [d, v] of Object.entries(p.days)) if (d >= keepFrom) days[d] = v;
  return { ...p, days };
}

/**
 * Merge plan.movements into the stored library.
 * New ids are added. For known ids, name / reps / sets / spinal / step follow
 * the plan. The stored kg is NEVER overwritten. Returns { movements, changed }.
 */
export function mergeMovements(stored, planMovements) {
  const movements = Array.isArray(stored) ? stored.map((m) => ({ ...m })) : [];
  let changed = false;
  if (!Array.isArray(planMovements)) return { movements, changed };
  for (const pm of planMovements) {
    if (!pm || !pm.id) continue;
    const m = movements.find((x) => x.id === pm.id);
    if (!m) {
      movements.push({ id: pm.id, name: pm.name || pm.id, kg: +pm.kg || 0, reps: +pm.reps || 1, sets: +pm.sets || 1, spinal: !!pm.spinal, ...(pm.step ? { step: +pm.step } : {}) });
      changed = true;
      continue;
    }
    for (const f of ["name", "reps", "sets", "spinal", "step"]) {
      if (pm[f] !== undefined && m[f] !== pm[f]) { m[f] = pm[f]; changed = true; }
    }
  }
  return { movements, changed };
}

/**
 * The day's prescription for a movement: optional fields on the block win,
 * the library fills the gaps.
 */
export function prescription(block, m) {
  const b = block || {};
  const num = (v) => (v === undefined || v === null || v === "" || isNaN(+v) ? undefined : +v);
  return {
    sets: num(b.sets) ?? m?.sets ?? 1,
    reps: num(b.reps) ?? m?.reps ?? 1,
    kg: num(b.kg),                       // target load for the day, if any
    effort: b.effort != null ? String(b.effort) : null,
    rest: num(b.rest),
    fromDay: ["sets", "reps", "kg", "effort", "rest"].some((f) => b[f] !== undefined),
  };
}

/** Sorted dates in the chip window: this week's Monday to +13 days. */
export function chipDates(p, today = localISO()) {
  const mon = addDays(today, -((new Date(today + "T12:00:00").getDay() + 6) % 7));
  const end = addDays(mon, 13);
  return Object.keys(p?.days || {}).filter((d) => d >= mon && d <= end).sort();
}

export const GRP_LABEL = { prerun: "Pre-run warm-up" };
export const groupLabel = (ref) => GRP_LABEL[ref] || String(ref).replace(/[-_]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
