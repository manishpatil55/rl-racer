// Small helpers for writing numbers the same way everywhere.
export const clockText = t => { const s = Math.max(0, t), m = Math.floor(s / 60 + 1e-9); return `${m}:${(s - m * 60).toFixed(3).padStart(6, '0')}`; };
export const signed = (t, d = 3) => (t < 0 ? '-' : '+') + Math.abs(t).toFixed(d);
export const spell = s => s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(s / 60)} min ${String(Math.floor(s % 60)).padStart(2, '0')} s` : `${(s / 3600).toFixed(1)} hours`;
/** What the learner makes of one choice. earlier: a crash whose costly choices came before this one, once the critic had already seen it coming. */
export function ruling({ worth, better }, earlier = false) {
  const lot = v => { const k = Math.round(Math.abs(v)); return `${k} point${k === 1 ? '' : 's'}`; }, off = Math.round(Math.abs(better)), less = better < 0;
  if (Math.round(worth) >= 0) return `It expected ${lot(worth).replace(' ', ' more ')} and ended up ${off} ${less ? 'short of that, so it does this less.' : 'above that, so it does this more.'}`;
  return `It already expected to lose ${lot(worth)} and ended up ${off} ${less ? 'worse than that, so it does this less.' : earlier ? 'better than that. The blame goes to the red choices before this one.' : 'better than that, so it does this more.'}`;
}
