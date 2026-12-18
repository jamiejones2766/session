/* Network: plan pull (raw, public), session push (Contents API, token),
   and history pull (repo's data/sessions, for lift history beyond 100). */
import { S, KEYS, save, setPlan } from "./store.js";
import { trimPlan } from "./plan.js";
import { diffPlans } from "./insights.js";
import { legacyPath } from "./session.js";
import { addDays, localISO } from "./util.js";

const raw = (path) => `https://raw.githubusercontent.com/${S.cfg.owner}/${S.cfg.repo}/main/${path}?t=${Date.now()}`;

export function planAge() {
  if (!S.planMeta.at) return null;
  const mins = Math.floor((Date.now() - S.planMeta.at) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return hrs < 24 ? `${hrs}h ago` : `${Math.floor(hrs / 24)}d ago`;
}

/**
 * data/readiness/YYYY-MM-DD.json, written by the coaching chat each morning.
 * Fetches today's file into a 14-day cache. Optional: a missing file (not
 * written yet, or a day off) is not an error.
 */
async function fetchReadiness() {
  const t = localISO();
  try {
    const r = await fetch(raw(`data/readiness/${t}.json`), { cache: "no-store" });
    if (!r.ok) return;
    const j = await r.json();
    if (!j || typeof j !== "object") return;
    const from = addDays(t, -14);
    const keep = {};
    for (const [d, v] of Object.entries(S.readiness || {})) if (d >= from) keep[d] = v;
    keep[t] = j;
    S.readiness = keep;
    save(KEYS.readiness, keep);
  } catch (e) { /* readiness is a nicety; never block the plan on it */ }
}

/** Remember what a refresh changed (today to +7 days) until it is dismissed. */
function noteChanges(oldPlan) {
  if (!oldPlan) return;
  const t = localISO();
  const diff = diffPlans(oldPlan, S.plan, t, addDays(t, 7), S.blockState.movements);
  if (!diff.length) return;
  const prev = S.planChanges?.days || [];
  const merged = [...diff];
  for (const p of prev) {
    if (p.date < t) continue;
    const same = merged.find((x) => x.date === p.date);
    if (same) same.items = [...same.items, ...p.items.filter((i) => !same.items.includes(i))];
    else merged.push(p);
  }
  merged.sort((a, b) => a.date.localeCompare(b.date));
  S.planChanges = { at: Date.now(), days: merged };
  save(KEYS.changes, S.planChanges);
}

/** Returns { ok, why }. The caller toasts and renders. */
export async function fetchPlan() {
  const ready = fetchReadiness();
  try {
    const r = await fetch(raw("data/plan.json"), { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const p = await r.json();
    const before = S.plan;
    const sameAsCached = S.rawPlan && JSON.stringify(trimPlan(p, addDays(localISO(), -14))) === JSON.stringify(S.rawPlan);
    // Keep two weeks back on the phone; the repo keeps everything.
    setPlan(trimPlan(p, addDays(localISO(), -14)));
    if (!sameAsCached) noteChanges(before);
    await ready;
    S.planMeta = { at: Date.now(), ok: true, why: "" };
    save(KEYS.planMeta, S.planMeta);
    return { ok: true };
  } catch (e) {
    await ready;
    S.planMeta = { at: S.planMeta.at, ok: false, why: e.message || "offline" };
    save(KEYS.planMeta, S.planMeta);
    return { ok: false, why: S.planMeta.why };
  }
}

async function putFile(path, obj, message) {
  const body = { message, content: btoa(unescape(encodeURIComponent(JSON.stringify(obj, null, 1)))) };
  try {
    const r = await fetch(`https://api.github.com/repos/${S.cfg.owner}/${S.cfg.repo}/contents/${path}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${S.cfg.token}`, Accept: "application/vnd.github+json" },
      body: JSON.stringify(body),
    });
    if (r.ok) return { ok: true, why: "" };
    let detail = "";
    try { const j = await r.json(); detail = j.message ? ` — ${j.message}` : ""; } catch (e) {}
    const hint = r.status === 401 ? " (token expired or invalid)"
      : r.status === 403 ? " (token lacks Contents write)"
      : r.status === 404 ? " (token not granted to this repo, or owner/repo wrong)"
      : r.status === 422 ? " (file already exists at this path)" : "";
    return { ok: false, why: `HTTP ${r.status}${hint}${detail}`, status: r.status };
  } catch (e) { return { ok: false, why: `network: ${e.message || "offline"}` }; }
}

/**
 * Push one finished session. Sessions saved by this version carry a unique
 * `file`, so a 422 there means "already uploaded" (a dropped response) and is
 * safe to mark synced. Old entries use the old minute-resolution name.
 */
export async function pushSession(done) {
  if (!S.cfg.token) return { ok: false, why: "no token" };
  const path = done.file || legacyPath(done.finished);
  const { synced, fromRepo, ...body } = done;
  const res = await putFile(path, { ...body, synced: true }, `session log ${done.date}`);
  if (!res.ok && res.status === 422) return { ok: true, why: "already on remote" };
  return res;
}

export async function syncUnsent() {
  const pending = S.history.filter((h) => !h.synced);
  if (!pending.length) { S.ui.syncMsg = "All sessions synced"; return; }
  let n = 0;
  const fails = [];
  for (const h of pending) {
    const res = await pushSession(h);
    if (res.ok) { h.synced = true; n++; if (res.why) fails.push(`${h.date}: ${res.why}`); }
    else fails.push(`${h.date}: ${res.why}`);
  }
  save(KEYS.history, S.history);
  const stuck = pending.length - n;
  S.ui.syncMsg = stuck === 0 ? `Synced ${n} ✓${fails.length ? ` · ${fails.join(" · ")}` : ""}` : `Synced ${n}, ${stuck} failed · ${fails.join(" · ")}`;
}

/**
 * Fetch data/sessions/*.json from the repo into a local cache, downloading
 * only files not already cached. Gives lift history beyond the 100 local
 * sessions and survives a phone change.
 */
export async function pullRemoteSessions() {
  const headers = { Accept: "application/vnd.github+json" };
  if (S.cfg.token) headers.Authorization = `Bearer ${S.cfg.token}`;
  try {
    const r = await fetch(`https://api.github.com/repos/${S.cfg.owner}/${S.cfg.repo}/contents/data/sessions?t=${Date.now()}`, { headers, cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const list = (await r.json()).filter((f) => f.type === "file" && f.name.endsWith(".json"));
    const files = S.remote.files || {};
    let added = 0;
    for (const f of list) {
      // Re-download when the file changed in the repo (sha differs), e.g. a hand clean-up.
      if (files[f.name] && files[f.name].sha === f.sha) continue;
      try {
        const fr = await fetch(raw(f.path), { cache: "no-store" });
        if (!fr.ok) continue;
        const obj = await fr.json();
        if (obj && Array.isArray(obj.sets)) { files[f.name] = { ...obj, file: f.path, sha: f.sha }; added++; }
      } catch (e) { /* skip one bad file, keep the rest */ }
    }
    const names = new Set(list.map((f) => f.name));
    for (const k of Object.keys(files)) if (!names.has(k)) delete files[k];
    S.remote = { at: Date.now(), files };
    save(KEYS.remote, S.remote);
    return { ok: true, added, total: list.length };
  } catch (e) {
    return { ok: false, why: e.message || "offline" };
  }
}
