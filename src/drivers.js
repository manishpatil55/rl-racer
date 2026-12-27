// The drivers you have trained, one for each circuit, kept in this browser.
const KEY = 'beat-the-lap-driver-', spare = new Map();
export const pack = a => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
export const unpack = w => { const b = atob(w), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Float32Array(u.buffer); };
const each = (s, f) => ({ ...s, pack: f(s.pack), best: s.best && { ...s.best, w: f(s.best.w) }, ages: s.ages.map(a => ({ ...a, w: f(a.w) })) });
export function keepDriver(slug, rec) { const text = JSON.stringify({ ...rec, v: 1, state: each(rec.state, pack) }); spare.set(slug, text); try { localStorage.setItem(KEY + slug, text); return true; } catch (e) { return false; } } // a private window forgets it on closing
export function readDriver(slug) { let t = spare.get(slug); if (!t) try { t = localStorage.getItem(KEY + slug); } catch (e) { /* not allowed to look */ } if (!t) return null; try { const r = JSON.parse(t); if (r.v !== 1) return null; r.state = each(r.state, unpack); return r; } catch (e) { return null; } }
export function dropDriver(slug) { spare.delete(slug); try { localStorage.removeItem(KEY + slug); } catch (e) { /* nothing kept */ } }
