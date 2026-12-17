/* Side effects for the gym floor: beeps, haptics, wake lock, toast. */
let actx = null;
export function beep(freq = 880, ms = 180, when = 0) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === "suspended") actx.resume();
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = freq; o.type = "square";
    g.gain.setValueAtTime(0.15, actx.currentTime + when);
    g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + when + ms / 1000);
    o.connect(g); g.connect(actx.destination);
    o.start(actx.currentTime + when); o.stop(actx.currentTime + when + ms / 1000);
  } catch (e) {}
}
export const triple = () => { beep(880, 150, 0); beep(880, 150, 0.22); beep(1320, 420, 0.44); buzz([40, 60, 40, 60, 120]); };
/** Haptics where supported (Android). iOS ignores vibrate, so beeps stay. */
export const buzz = (p = 15) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };

let wakeLock = null;
export async function lockScreen() { try { if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen"); } catch (e) {} }
export function unlockScreen() { try { wakeLock && wakeLock.release(); } catch (e) {} wakeLock = null; }

let toastEl = null, toastT = null;
/** toast(msg) or toast(msg, { label, act }) for an action button (e.g. UNDO). */
export function toast(msg, action, ms = 2200) {
  if (toastEl) toastEl.remove();
  clearTimeout(toastT);
  const t = document.createElement("div");
  t.className = "toast" + (action ? " withact" : "");
  const span = document.createElement("span");
  span.textContent = msg;
  t.appendChild(span);
  if (action) {
    const b = document.createElement("button");
    b.className = "toastbtn";
    b.textContent = action.label;
    b.dataset.act = action.act;
    t.appendChild(b);
  }
  document.body.appendChild(t);
  toastEl = t;
  toastT = setTimeout(() => { t.remove(); if (toastEl === t) toastEl = null; }, action ? Math.max(ms, 5000) : ms);
}
export const clearToast = () => { if (toastEl) toastEl.remove(); toastEl = null; };
