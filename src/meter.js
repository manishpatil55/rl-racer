// The frame meter: how long frames really take, and where the time goes. Off until someone asks for it.

/** The last few seconds of frame times, in one block of numbers that never grows. */
export class Times {
  constructor(n = 240) { this.ms = new Float32Array(n); this.sorted = new Float32Array(n); this.at = 0; this.n = 0; }
  add(ms) { this.ms[this.at] = ms; this.at = (this.at + 1) % this.ms.length; if (this.n < this.ms.length) this.n++; }
  /** fps, the middle frame, the slowest 1 in 100, and the share of frames that took over half as long again as the middle one. */
  read() {
    if (!this.n) return { fps: 0, mid: 0, slow: 0, late: 0 }; const { n } = this, a = this.sorted.subarray(0, n); a.set(this.ms.subarray(0, n)); a.sort(); let sum = 0, late = 0; const mid = a[n >> 1]; for (let i = 0; i < n; i++) { sum += a[i]; if (a[i] > mid * 1.5) late++; }
    return { fps: sum > 0 ? 1000 * n / sum : 0, mid, slow: a[Math.min(n - 1, Math.floor(n * 0.99))], late: late / n };
  }
}
/** Lets a frame through only when it is due, so a 120 Hz screen can run at 60. fps 0 lets every frame through. */
export class Pacer {
  constructor() { this.due = 0; }
  ready(now, fps) { if (!fps) return true; const gap = 1000 / fps; if (now < this.due - 1.5) return false; this.due = now - this.due > gap ? now + gap : this.due + gap; return true; }
}

/** The small panel in the corner. info(): what the game knows about the frame just drawn. */
export function makeMeter(info) {
  const e = document.createElement('section'), k = document.createElement('canvas'), t = document.createElement('p'), r = Math.min(2, devicePixelRatio || 1), W = 216, H = 44; e.className = 'meter'; e.hidden = true; e.setAttribute('aria-label', 'Frame meter'); k.width = W * r; k.height = H * r; e.append(k, t); document.body.append(e); const g = k.getContext('2d'), times = new Times(); let wait = 0;
  return {
    times, get on() { return !e.hidden; }, set on(v) { e.hidden = !v; wait = 0; },
    add(ms) {
      times.add(ms); if (e.hidden || (wait -= ms) > 0) return; wait = 125; const q = times.read(), i = info(), y = v => H - Math.min(1, v / 40) * H, n = times.n, bar = W / times.ms.length;
      g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H); for (let j = 0; j < n; j++) { const v = times.ms[(times.at - n + j + times.ms.length) % times.ms.length]; g.fillStyle = v > 34 ? '#ff5a4a' : v > 18 ? '#ffc21a' : '#4fd08a'; g.fillRect((times.ms.length - n + j) * bar, y(v), bar, H); } g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(0, y(16.7), W, 1);
      t.textContent = `${Math.round(q.fps)} fps, ${q.mid.toFixed(1)} ms a frame, slowest 1% ${q.slow.toFixed(0)} ms\nGame ${i.cpu.toFixed(1)} ms, graphics ${i.gpu ? `${i.gpu.toFixed(1)} ms` : 'not measured here'}\n${i.calls} draw calls, ${(i.tris / 1000).toFixed(0)}k triangles\n${i.pixels}, ${i.level}${i.more ? `\n${i.more}` : ''}`;
    },
  };
}
