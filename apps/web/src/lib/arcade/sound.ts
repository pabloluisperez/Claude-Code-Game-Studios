/** Tiny WebAudio synth for the arcade match: no audio files, never throws. */
const KEY = 'smt.arcade.muted';

export interface ArcadeSound {
  start(): void;
  kick(power: number): void;
  whistle(kind: 'start' | 'half' | 'full'): void;
  roar(): void;
  clang(): void;
  setMuted(m: boolean): void;
  readonly muted: boolean;
  destroy(): void;
}

/** `crowdLevel` 0..1 = attendance: an empty ground is quiet, a full one roars. */
export function createSound(crowdLevel = 0.7): ArcadeSound {
  const base = 0.012 + 0.07 * Math.max(0, Math.min(1, crowdLevel));
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let crowd: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let muted = false;
  try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage unavailable */ }

  const safe = (fn: (c: AudioContext, out: GainNode) => void) => {
    if (!ctx || !master) return;
    try { fn(ctx, master); } catch { /* audio is best-effort */ }
  };
  const noiseSrc = (c: AudioContext, loop = false) => {
    const s = c.createBufferSource();
    s.buffer = noise;
    s.loop = loop;
    return s;
  };

  return {
    get muted() { return muted; },
    start() {
      if (ctx) { void ctx.resume(); return; }
      try {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : 0.8;
        master.connect(ctx.destination);
        noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; // render-only randomness
        const src = noiseSrc(ctx, true);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass'; bp.frequency.value = 550; bp.Q.value = 0.35;
        crowd = ctx.createGain();
        crowd.gain.value = base;
        src.connect(bp).connect(crowd).connect(master);
        src.start();
        void ctx.resume();
      } catch { ctx = null; master = null; }
    },
    kick(power) {
      safe((c, out) => {
        const t = c.currentTime;
        const v = Math.min(1, 0.25 + power * 0.75);
        const o = c.createOscillator(); const g = c.createGain();
        o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.09);
        g.gain.setValueAtTime(0.5 * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        o.connect(g).connect(out); o.start(t); o.stop(t + 0.13);
        const n = noiseSrc(c); const lp = c.createBiquadFilter(); const ng = c.createGain();
        lp.type = 'lowpass'; lp.frequency.value = 900;
        ng.gain.setValueAtTime(0.25 * v, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
        n.connect(lp).connect(ng).connect(out); n.start(t); n.stop(t + 0.06);
      });
    },
    whistle(kind) {
      safe((c, out) => {
        const blasts = kind === 'full' ? [0, 0.45, 0.9] : [0];
        const len = kind === 'start' ? 0.35 : kind === 'half' ? 0.8 : 0.35;
        for (const off of blasts) {
          const t = c.currentTime + off;
          const o = c.createOscillator(); const g = c.createGain();
          const lfo = c.createOscillator(); const lg = c.createGain();
          o.type = 'sine'; o.frequency.value = 2900;
          lfo.frequency.value = 32; lg.gain.value = 0.12;
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.28, t + 0.03);
          g.gain.setValueAtTime(0.28, t + len - 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
          lfo.connect(lg).connect(g.gain);
          o.connect(g).connect(out);
          o.start(t); lfo.start(t); o.stop(t + len + 0.02); lfo.stop(t + len + 0.02);
        }
      });
    },
    roar() {
      safe((c, out) => {
        const t = c.currentTime;
        const n = noiseSrc(c); const bp = c.createBiquadFilter(); const g = c.createGain();
        bp.type = 'bandpass'; bp.Q.value = 0.6;
        bp.frequency.setValueAtTime(400, t); bp.frequency.linearRampToValueAtTime(950, t + 1.2);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.1 + 0.5 * Math.min(1, base / 0.07), t + 0.5); // goal roar scales with the crowd
        g.gain.exponentialRampToValueAtTime(0.001, t + 3.6);
        n.loop = true;
        n.connect(bp).connect(g).connect(out); n.start(t); n.stop(t + 3.7);
        if (crowd) {
          crowd.gain.cancelScheduledValues(t);
          crowd.gain.setValueAtTime(base, t); crowd.gain.linearRampToValueAtTime(base * 2.4, t + 0.6);
          crowd.gain.linearRampToValueAtTime(base, t + 5);
        }
      });
    },
    clang() {
      safe((c, out) => {
        const t = c.currentTime;
        for (const f of [880, 1320, 2230]) {
          const o = c.createOscillator(); const g = c.createGain();
          o.type = 'triangle'; o.frequency.value = f;
          g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
          o.connect(g).connect(out); o.start(t); o.stop(t + 0.52);
        }
      });
    },
    setMuted(m) {
      muted = m;
      try { localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* ignore */ }
      if (master) master.gain.value = m ? 0 : 0.8;
    },
    destroy() {
      try { void ctx?.close(); } catch { /* ignore */ }
      ctx = null; master = null; crowd = null;
    },
  };
}
