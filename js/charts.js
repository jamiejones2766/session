/* Tiny single-series SVG line chart. One series, so no legend: the title
   names it. A tap on a point (large hit target) sets the readout above the
   plot; the list under each chart is its table view. */
import { esc } from "./util.js";

/**
 * pts: [{ label, y, text }] in time order. opts: { id, tip, yMin, yMax,
 * threshold: { y, label }, fmtY }.
 */
export function lineChart(pts, opts) {
  const W = 340, H = 150, L = 40, R = 10, T = 12, B = 22;
  const fmtY = opts.fmtY || ((v) => String(v));
  if (!pts.length) return `<div class="chartempty">No data yet</div>`;
  const ys = pts.map((p) => p.y);
  let lo = opts.yMin ?? Math.min(...ys), hi = opts.yMax ?? Math.max(...ys);
  if (opts.threshold) hi = Math.max(hi, opts.threshold.y);
  if (hi === lo) { hi += 1; lo = Math.max(0, lo - 1); }
  const pad = (hi - lo) * 0.08;
  if (opts.yMin == null) lo -= pad;
  if (opts.yMax == null) hi += pad;
  const x = (i) => L + (pts.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (pts.length - 1));
  const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const ticks = [lo, (lo + hi) / 2, hi];
  const tickVal = (v) => (hi - lo > 6 ? Math.round(v) : Math.round(v * 10) / 10);
  const grid = ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="cgrid"/><text x="${L - 6}" y="${y(v) + 3.5}" class="caxis" text-anchor="end">${esc(fmtY(tickVal(v)))}</text>`).join("");
  const thr = opts.threshold ? `<line x1="${L}" x2="${W - R}" y1="${y(opts.threshold.y)}" y2="${y(opts.threshold.y)}" class="cthr"/><text x="${W - R}" y="${y(opts.threshold.y) - 4}" class="cthrlbl" text-anchor="end">${esc(opts.threshold.label)}</text>` : "";
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join("");
  const tip = Math.min(opts.tip ?? pts.length - 1, pts.length - 1);
  const dots = pts.map((p, i) => `
    <circle cx="${x(i)}" cy="${y(p.y)}" r="${i === tip ? 5.5 : 4}" class="cdot ${i === tip ? "on" : ""} ${opts.threshold && p.y > opts.threshold.y ? "over" : ""}"/>
    <rect x="${x(i) - 14}" y="${T}" width="28" height="${H - T - B}" fill="transparent" data-act="chartTip" data-chart="${esc(opts.id)}" data-i="${i}"/>`).join("");
  const xl = [0, pts.length - 1].filter((v, i, a) => a.indexOf(v) === i).map((i) => `<text x="${x(i)}" y="${H - 6}" class="caxis" text-anchor="${i === 0 && pts.length > 1 ? "start" : "end"}">${esc(pts[i].label)}</text>`).join("");
  return `<div class="chart">
    <div class="chartread">${esc(pts[tip].text || `${pts[tip].label}: ${fmtY(pts[tip].y)}`)}</div>
    <svg viewBox="0 0 ${W} ${H}" class="csvg" role="img" aria-label="${esc(opts.title || "chart")}">
      ${grid}${thr}<path d="${path}" class="cline"/>${dots}${xl}
    </svg></div>`;
}
