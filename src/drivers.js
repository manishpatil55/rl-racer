// The drivers you have trained, one for each circuit, kept in this browser with everything that was written down about them.
const KEY = 'beat-the-lap-driver-', spare = new Map(), KINDS = { f: Float32Array, i: Int8Array, u: Uint8Array };
const text = a => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const bytes = w => { const b = atob(w), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
/** Anything with rows of numbers in it, as text and back. */
export const freeze = v => JSON.stringify(v, (k, a) => { for (const t in KINDS) if (a instanceof KINDS[t]) return { $: t, d: text(a) }; return a; });
export const thaw = t => JSON.parse(t, (k, a) => a && typeof a === 'object' && a.$ && KINDS[a.$] ? new KINDS[a.$](bytes(a.d)) : a);
const old = w => typeof w === 'string' ? new Float32Array(bytes(w)) : w; // older saves kept their networks as bare text
export function keepDriver(slug, rec) { const t = freeze({ ...rec, v: 1 }); spare.set(slug, t); try { localStorage.setItem(KEY + slug, t); return true; } catch (e) { return false; } } // a private window forgets it on closing
export function readDriver(slug) { let t = spare.get(slug); if (!t) try { t = localStorage.getItem(KEY + slug); } catch (e) { /* not allowed to look */ } if (!t) return null; try { const r = thaw(t), s = r.state; if (r.v !== 1) return null; s.pack = old(s.pack); if (s.best) s.best.w = old(s.best.w); for (const a of s.ages) a.w = old(a.w); return r; } catch (e) { return null; } }
/** The brain to show for a driver that is resting: the one that drove its best lap, or else the newest there is. */
export const brainOf = s => s.best || s.now || s.ages[s.ages.length - 1] || null;
export function dropDriver(slug) { spare.delete(slug); try { localStorage.removeItem(KEY + slug); } catch (e) { /* nothing kept */ } }

/** One version of a driver as a file of its own: the networks, and everything needed to know where they came from. */
export const checkpoint = ({ track, seed, settings, version }) => ({ format: 'beat-the-lap driver', v: 1, track, seed, settings, sizes: [31, settings.hidden, settings.hidden, 2], run: version.run, round: version.round, choices: version.decisions, seconds: version.spent, why: version.why || '', metrics: { lap: version.time || null, mistakes: version.mistakes ?? null, pointsPerSecond: version.points ?? null }, weights: version.w });
