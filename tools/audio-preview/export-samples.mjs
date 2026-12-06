/**
 * Renders #338 combat synth previews to WAV files (local listening).
 * Usage: node tools/audio-preview/export-samples.mjs [outDir]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const sampleRate = 44100;
const outDir = resolve(
  process.argv[2] ??
    join(process.env.USERPROFILE ?? ".", "Desktop", "bac-338-audio-samples"),
);

const crack = (hz, duration, level = 0.055, endRatio = 0.22) => ({
  wave: "noise",
  hz,
  endHz: hz * endRatio,
  duration,
  level,
  filter: hz,
});
const body = (hz, duration, level = 0.045, wave = "triangle") => ({
  wave,
  hz,
  endHz: hz * 0.3,
  duration,
  level,
});

const tank = [
  crack(980, 0.24, 0.07),
  body(58, 0.42, 0.085),
  {
    wave: "sawtooth",
    hz: 42,
    endHz: 28,
    duration: 0.28,
    level: 0.04,
    delay: 0.04,
  },
];

const CUES = {
  soldier: [crack(2800, 0.07), body(170, 0.06, 0.025)],
  "machine-gunner": [
    crack(3200, 0.032, 0.042),
    { ...crack(2900, 0.028, 0.034), delay: 0.045 },
    { ...crack(2600, 0.026, 0.028), delay: 0.09 },
    body(210, 0.05, 0.018),
  ],
  tank,
  artillery: [
    crack(620, 0.4, 0.08),
    body(40, 0.78, 0.09),
    {
      wave: "sawtooth",
      hz: 32,
      endHz: 18,
      duration: 0.55,
      level: 0.045,
      delay: 0.06,
    },
  ],
  "rpg-soldier": [
    crack(1100, 0.22, 0.045),
    { wave: "sawtooth", hz: 320, endHz: 90, duration: 0.32, level: 0.04 },
    body(70, 0.28, 0.05),
  ],
  warship: [crack(800, 0.3, 0.07), body(52, 0.55, 0.075)],
  "destruction-infantry": [
    crack(1600, 0.09, 0.04, 0.18),
    body(210, 0.11, 0.028),
  ],
  "destruction-vehicle": [
    crack(900, 0.2, 0.055, 0.18),
    body(62, 0.42, 0.07, "sawtooth"),
    { ...crack(480, 0.28, 0.035, 0.18), delay: 0.05 },
  ],
  "destruction-building": [
    crack(650, 0.28, 0.06, 0.18),
    body(42, 0.7, 0.08, "sawtooth"),
    { ...body(90, 0.45, 0.035), delay: 0.08 },
    { ...crack(320, 0.4, 0.03, 0.18), delay: 0.12 },
  ],
  impact: [crack(2400, 0.06, 0.032, 0.18), body(140, 0.08, 0.02)],
  "impact-hard": [
    crack(1800, 0.08, 0.038, 0.18),
    body(95, 0.12, 0.028, "square"),
  ],
  "spatial-near-tank": tank.map((v) => ({ ...v, level: v.level })),
  "spatial-far-tank": tank.map((v) => ({ ...v, level: v.level * 0.12 })),
};

function cueDuration(voices) {
  let end = 0.05;
  for (const voice of voices)
    end = Math.max(end, (voice.delay ?? 0) + voice.duration + 0.05);
  return end;
}

function osc(wave, phase) {
  const t = phase % 1;
  if (wave === "sine") return Math.sin(2 * Math.PI * t);
  if (wave === "triangle") return 4 * Math.abs(t - 0.5) - 1;
  if (wave === "sawtooth") return 2 * t - 1;
  if (wave === "square") return t < 0.5 ? 1 : -1;
  return 0;
}

function renderCue(voices) {
  const duration = cueDuration(voices);
  const samples = Math.ceil(duration * sampleRate);
  const mix = new Float32Array(samples);
  let seed = 0x430;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x80000000 - 1;
  };

  for (const voice of voices) {
    const start = Math.floor((voice.delay ?? 0) * sampleRate);
    const len = Math.floor(voice.duration * sampleRate);
    const attack = Math.max(
      1,
      Math.floor(Math.min(0.006, voice.duration / 4) * sampleRate),
    );
    for (let i = 0; i < len; i++) {
      const u = i / Math.max(1, len - 1);
      const hz = voice.hz * Math.pow(voice.endHz / voice.hz, u);
      let gain;
      if (i < attack) gain = 0.0001 + (voice.level - 0.0001) * (i / attack);
      else {
        const remain = (len - 1 - i) / Math.max(1, len - 1 - attack);
        gain = Math.max(0.0001, voice.level * Math.pow(remain, 1.6));
      }
      let sample;
      if (voice.wave === "noise") {
        // Simple lowpass-ish by mixing previous sample toward noise.
        const raw = noise();
        const cutoff = Math.min(1, (voice.filter ?? voice.hz) / 8000);
        sample = raw * cutoff;
      } else {
        const phase = (i / sampleRate) * hz;
        sample = osc(voice.wave, phase);
      }
      const idx = start + i;
      if (idx < samples) mix[idx] += sample * gain;
    }
  }

  // Soft limit
  for (let i = 0; i < samples; i++) mix[i] = Math.tanh(mix[i] * 1.8);

  const data = Buffer.alloc(44 + samples * 2);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + samples * 2, 4);
  data.write("WAVE", 8);
  data.write("fmt ", 12);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(sampleRate, 24);
  data.writeUInt32LE(sampleRate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const s = Math.max(-1, Math.min(1, mix[i]));
    data.writeInt16LE((s < 0 ? s * 0x8000 : s * 0x7fff) | 0, 44 + i * 2);
  }
  return data;
}

mkdirSync(outDir, { recursive: true });
for (const [name, voices] of Object.entries(CUES)) {
  const wav = renderCue(voices);
  const path = join(outDir, `${name}.wav`);
  writeFileSync(path, wav);
  console.log("wrote", path, `(${wav.length} bytes)`);
}
console.log(`\nExported ${Object.keys(CUES).length} samples to:\n${outDir}`);
