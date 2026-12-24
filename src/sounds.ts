import { randomElement } from "./helpers";

function freq(step: number): number {
  return 440 * Math.pow(Math.pow(2, 1 / 12), step);
}

const __ = -24000;
const W = 1, H = 2, Q = 4, E = 8;
const A3 = -12, B3 = -10, C3 = -9, D3 = -7, E3 = -5, F3 = -4;
const Ab4 = -1, A4 = 0, B4 = 2, C4 = 3, D4 = 5, E4 = 7, F4 = 8;
const Ab5 = 11, A5 = 12;

const ORGAN = [-0.8, 1, 0.8, 0.8, -0.8, -0.8, -1];
export const BPM = 240;

const A_HARMONIC_MINOR = [
  A3, B3, C3, D3, F3, E3, Ab4, A4,
  A4, B4, C4, D4, F4, E4, Ab5, A5,
];

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let masterVol = 0.78;
let muted = false;
let musicStarted = false;

try {
  const raw = String(window.name || "");
  const m = raw.match(/owa:v=([0-9.]+)(?::([01]))?/);
  if (m) {
    const v = parseFloat(m[1]);
    if (Number.isFinite(v)) masterVol = Math.max(0, Math.min(1, v));
    if (m[2] === "1") muted = true;
  }
} catch (_) {}

function syncMasterGain(rampSec = 0.04) {
  if (!ctx || !masterGain) return;
  const target = muted ? 0 : masterVol * 0.55;
  try {
    masterGain.gain.cancelScheduledValues(ctx.currentTime);
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, Math.max(0.015, rampSec));
  } catch (_) {
    masterGain.gain.value = target;
  }
}

export function setMasterAudio(vol: number, isMuted: boolean) {
  if (Number.isFinite(vol)) masterVol = Math.max(0, Math.min(1, vol));
  muted = Boolean(isMuted);
  syncMasterGain(0.03);
  (window as any).__NM_SYNC_HUD?.();
}

export function toggleMute(): boolean {
  muted = !muted;
  if (!muted && masterVol <= 0.01) masterVol = 0.78;
  syncMasterGain(0.03);
  (window as any).__NM_SYNC_HUD?.();
  return !muted;
}

export function isAudioActive(): boolean {
  return !muted && masterVol > 0.005;
}

window.addEventListener("message", (ev) => {
  const d = ev?.data;
  if (!d || typeof d !== "object") return;
  if (d.owa === "volume") {
    setMasterAudio(typeof d.volume === "number" ? d.volume : masterVol, Boolean(d.muted));
  }
});

interface Synth {
  volume: GainNode;
  gain: GainNode;
  osc: OscillatorNode;
  filter: BiquadFilterNode;
  started: boolean;
  play(time: number, frequency: number, duration: number): void;
  start(): void;
  enter(): void;
  exit(): void;
}

export const synths = {
  kick: {
    enter() {
      _synths.kick?.enter();
    },
    exit() {
      _synths.kick?.exit();
    },
  },
};

interface Voices {
  kick: Synth;
  ambientOrgan: Synth;
  bass: Synth;
  kingsOrgan1: Synth;
  kingsOrgan2: Synth;
  kingsBass: Synth;
}

const _synths: Partial<Voices> = {};
let songStart = 0;

function ensureCtx(): AudioContext | null {
  if (ctx) {
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : masterVol * 0.55;
    masterGain.connect(ctx.destination);
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  } catch (_) {
    return null;
  }
}

function createReverb(ac: AudioContext, duration = 2.5, decay = 2) {
  const convolver = ac.createConvolver();
  const rate = ac.sampleRate;
  const length = Math.floor(rate * duration);
  const impulse = ac.createBuffer(2, length, rate);
  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);
  let fade = 1;
  for (let i = 0; i < length; i++) {
    if (i % 32 === 0) fade = Math.pow(1 - i / length, decay);
    left[i] = (Math.random() * 2 - 1) * fade;
    right[i] = (Math.random() * 2 - 1) * fade;
  }
  convolver.buffer = impulse;
  return convolver;
}

function makeSynth(ac: AudioContext): Synth {
  const volume = ac.createGain();
  volume.gain.value = 0;
  volume.connect(masterGain!);
  const gain = ac.createGain();
  gain.gain.value = 0;
  gain.connect(volume);
  const filter = ac.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 500;
  filter.connect(gain);
  const osc = ac.createOscillator();
  osc.connect(filter);
  return {
    gain,
    osc,
    filter,
    volume,
    started: false,
    play(time, frequency) {
      gain.gain.setValueAtTime(0.18, time);
      osc.frequency.setValueAtTime(frequency, time);
    },
    start() {
      if (!this.started) {
        this.started = true;
        this.osc.start();
      }
      this.enter();
    },
    enter() {
      volume.gain.linearRampToValueAtTime(0.45, ac.currentTime + 0.8);
    },
    exit() {
      volume.gain.linearRampToValueAtTime(0, ac.currentTime + 0.8);
    },
  };
}

function makeOrgan(ac: AudioContext, duration = 1, decay = 1): Synth {
  const synth = makeSynth(ac);
  synth.osc.setPeriodicWave(ac.createPeriodicWave(ORGAN, ORGAN));
  const reverb = createReverb(ac, duration, decay);
  reverb.connect(synth.gain);
  synth.filter.connect(reverb);
  synth.filter.type = "highpass";
  synth.filter.frequency.value = 200;
  return synth;
}

function makeKick(ac: AudioContext): Synth {
  const synth = makeSynth(ac);
  synth.filter.type = "lowpass";
  synth.filter.frequency.value = 80;
  synth.osc.frequency.value = 150;
  synth.play = (time) => {
    synth.osc.frequency.setValueAtTime(150, time);
    synth.gain.gain.setValueAtTime(0.9, time);
    synth.filter.frequency.setValueAtTime(80, time);
    synth.osc.frequency.exponentialRampToValueAtTime(0.001, time + 0.5);
    synth.gain.gain.exponentialRampToValueAtTime(0.001, time + 0.5);
    synth.filter.frequency.linearRampToValueAtTime(0.001, time + 0.5);
  };
  return synth;
}

function makeLead(ac: AudioContext): Synth {
  const synth = makeSynth(ac);
  const convolver = createReverb(ac, 2.2, 1.2);
  convolver.connect(synth.gain);
  synth.filter.connect(convolver);
  synth.osc.type = "sawtooth";
  synth.play = (time, frequency) => {
    synth.osc.frequency.setValueAtTime(frequency, time);
    synth.gain.gain.setValueAtTime(0.22, time);
    synth.gain.gain.setTargetAtTime(0, time + 0.05, 0.2);
  };
  return synth;
}

function sequence(ac: AudioContext, pattern: number[], retune: number, synth: Synth) {
  // On a whole second of the song, so a voice that joins later is in step with the others.
  let time = songStart + Math.ceil(ac.currentTime + 0.05 - songStart);
  function loop() {
    const looper = ac.createOscillator();
    looper.start(time);
    for (let i = 0; i < pattern.length; i += 2) {
      const note = pattern[i];
      const hold = (60 / BPM) * (1 / (pattern[i + 1] / 4));
      synth.play(time, freq(note + retune), hold);
      time += hold;
    }
    looper.stop(time);
    looper.onended = () => loop();
  }
  loop();
}

function createPattern(beats = 4, lengths = [W, H, Q, E], notes = A_HARMONIC_MINOR) {
  let time = beats;
  const pattern: number[] = [];
  while (time > 0) {
    const length = randomElement(lengths);
    const note = randomElement(notes);
    const duration = 1 / length;
    if (time - duration < 0) continue;
    time -= duration;
    pattern.push(note, length);
  }
  return pattern;
}

function createBassline() {
  const a = createPattern(4, [E, Q], [A_HARMONIC_MINOR, A3, A3, A3, A3, A3].flat());
  const b = createPattern(4, [E, Q], A_HARMONIC_MINOR);
  return [a, a, a, b].flat();
}

export function play() {
  const ac = ensureCtx();
  if (!ac || !masterGain) return;
  if (musicStarted) {
    useLevelSynths();
    return;
  }
  musicStarted = true;
  songStart = ac.currentTime;

  // Safari lets sound begin only inside the press itself, and the voices come after it.
  const key = ac.createOscillator();
  key.start();
  key.stop(ac.currentTime + 0.1);

  syncMasterGain(1.5);
  setTimeout(useLevelSynths, 300);
}

/**
 * Makes the voices up to a level that are not there yet. One with the echo of a whole hall takes a tenth of a second, and far
 * longer on a slow phone, and all of them inside the press on Play held the title screen still. So the first is made once the
 * title has faded, and the others in the shop before their level, where nothing moves.
 */
function makeVoices(level: number) {
  if (!ctx || !musicStarted) return;
  const v = _synths;

  if (!v.ambientOrgan) sequence(ctx, [A4, E, A3, E], -36, (v.ambientOrgan = makeOrgan(ctx, 4, 1.2)));
  if (level >= 1 && !v.bass) sequence(ctx, createBassline(), -24, (v.bass = makeLead(ctx)));
  if (level >= 2 && !v.kick) sequence(ctx, [A4, H, __, H], -36, (v.kick = makeKick(ctx)));

  // The king's three come one by one in the last shops, and begin together.
  if (level >= 7 && !v.kingsOrgan1) v.kingsOrgan1 = makeOrgan(ctx, 2.2, 0.35);
  if (level >= 8 && !v.kingsOrgan2) v.kingsOrgan2 = makeOrgan(ctx, 2.5, 1);
  if (level >= 9 && !v.kingsBass) {
    v.kingsBass = makeOrgan(ctx, 1.2, 1);
    const p1 = [A4, H, B4, H, C4, H, B4, H];
    const p2 = [A4, H, B4, H, C4, H, D4, H];
    const p = [p1, p1, p1, p2].flat();
    sequence(ctx, p, 0, v.kingsOrgan1!);
    sequence(ctx, p, -12, v.kingsOrgan2!);
    sequence(ctx, [A4, W / 2, B4, W / 2, C4, W / 2, B4, W / 2], -36, v.kingsBass);
  }
}

export function useShopSynths() {
  _synths.kick?.exit();
  const next = game.level + 1;
  setTimeout(() => makeVoices(next), 700);
}

export function useLevelSynths() {
  makeVoices(game.level);
  const normal = [_synths.kick, _synths.bass];
  const boss = [_synths.kingsBass, _synths.kingsOrgan1, _synths.kingsOrgan2];
  if (game.level === 0) _synths.ambientOrgan?.start();
  if (game.level === 1) _synths.bass?.start();
  if (game.level === 2) _synths.kick?.start();
  if (game.level >= 9) {
    for (const s of normal) s?.exit();
    for (const s of boss) s?.start();
  } else {
    for (const s of boss) if (s?.started) s.exit();
    for (const s of normal) if (s?.started) s.enter();
  }
}

// Crisp gothic procedural SFX routed through masterGain
function toneBurst(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = "triangle", delay = 0) {
  if (muted || masterVol <= 0.005) return;
  const ac = ensureCtx();
  if (!ac || !masterGain) return;
  const now = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(vol, now + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(g);
  g.connect(masterGain);
  osc.start(now);
  osc.stop(now + dur + 0.02);
}

export function playCastSfx() {
  toneBurst(420, 175, 0.14, 0.24, "triangle");
  toneBurst(840, 320, 0.08, 0.1, "sine");
}

export function playHitSfx() {
  toneBurst(240, 82, 0.11, 0.22, "sawtooth");
}

export function playResurrectSfx() {
  toneBurst(220, 330, 0.26, 0.24, "triangle", 0);
  toneBurst(330, 440, 0.28, 0.2, "triangle", 0.07);
  toneBurst(440, 659.25, 0.34, 0.2, "sine", 0.14);
}

export function playBuySfx() {
  toneBurst(523.25, 659.25, 0.15, 0.22, "triangle", 0);
  toneBurst(783.99, 1046.5, 0.22, 0.2, "triangle", 0.08);
}

export function playHurtSfx() {
  toneBurst(150, 52, 0.24, 0.32, "sawtooth");
}

export function playWinSfx() {
  toneBurst(330, 330, 0.25, 0.22, "triangle", 0);
  toneBurst(440, 440, 0.25, 0.22, "triangle", 0.1);
  toneBurst(554.37, 554.37, 0.28, 0.22, "triangle", 0.2);
  toneBurst(659.25, 880, 0.48, 0.24, "triangle", 0.3);
}
