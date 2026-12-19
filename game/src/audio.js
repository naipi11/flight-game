// audio.js — every sound synthesized with WebAudio: engine drone tied to
// throttle, wind tied to airspeed, ring chimes, touchdown thumps, UI clicks
// and a soft music-box motif on the title screen. No audio files.
let ctx = null, master = null, engineOsc = null, engineGain = null, windSrc = null, windGain = null;
let muted = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);

  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  engineOsc.frequency.value = 55;
  const engineFilter = ctx.createBiquadFilter();
  engineFilter.type = 'lowpass'; engineFilter.frequency.value = 420;
  engineGain = ctx.createGain(); engineGain.gain.value = 0;
  engineOsc.connect(engineFilter).connect(engineGain).connect(master);
  engineOsc.start();

  const len = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; data[i] = last * 3; }
  windSrc = ctx.createBufferSource();
  windSrc.buffer = buffer; windSrc.loop = true;
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = 'bandpass'; windFilter.frequency.value = 700; windFilter.Q.value = 0.6;
  windGain = ctx.createGain(); windGain.gain.value = 0;
  windSrc.connect(windFilter).connect(windGain).connect(master);
  windSrc.start();
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.5;
  return muted;
}
export function isMuted() { return muted; }

// Called every frame while flying.
export function engineSound(throttle, speedRatio, jet) {
  if (!ctx) return;
  const t = ctx.currentTime;
  engineOsc.frequency.setTargetAtTime((jet ? 90 : 48) + throttle * (jet ? 260 : 85), t, 0.08);
  engineGain.gain.setTargetAtTime(0.015 + throttle * 0.075, t, 0.1);
  windGain.gain.setTargetAtTime(Math.min(0.16, speedRatio * speedRatio * 0.14), t, 0.15);
}
export function silenceEngine() {
  if (!ctx) return;
  engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
  windGain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
}

function tone(freq, dur, type = 'sine', gain = 0.16, when = 0, slideTo = null) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  osc.start(t); osc.stop(t + dur + 0.05);
}

export const sfx = {
  click: () => tone(660, 0.07, 'triangle', 0.08),
  ring: (n = 1) => { tone(880 + n * 90, 0.35, 'sine', 0.18); tone(1320 + n * 90, 0.4, 'sine', 0.1, 0.05); },
  stall: () => tone(1175, 0.16, 'square', 0.05),
  thump: (hard = false) => tone(hard ? 70 : 95, 0.28, 'sine', hard ? 0.4 : 0.22, 0, 42),
  crash: () => { tone(160, 0.7, 'sawtooth', 0.25, 0, 38); tone(60, 0.9, 'sine', 0.4, 0, 30); },
  fanfare: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.5, 'triangle', 0.16, i * 0.13)),
  unlock: () => [784, 988, 1175].forEach((f, i) => tone(f, 0.4, 'sine', 0.14, i * 0.1)),
  thunder: () => tone(52, 1.4, 'sine', 0.3, 0, 34),
};

// A gentle music-box loop for menus; returns a stop function.
export function titleMusic() {
  if (!ctx) return () => {};
  const notes = [523, 659, 784, 659, 587, 659, 523, 440, 523, 587, 659, 587, 523, 0, 392, 0];
  let i = 0, alive = true;
  const timer = setInterval(() => {
    if (!alive) return;
    const f = notes[i++ % notes.length];
    if (f) { tone(f, 0.9, 'sine', 0.055); tone(f * 2, 0.5, 'sine', 0.018); }
  }, 430);
  return () => { alive = false; clearInterval(timer); };
}
