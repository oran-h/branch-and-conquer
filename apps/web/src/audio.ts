let context: AudioContext | undefined;
let enabled = true;
/** Master volume from 0 (silent) to 1. */
let volume = 0.8;
export function enableAudio(value: boolean): void {
  enabled = value;
}
/** Sets the master volume from a 0–100 setting. */
export function setVolume(percent: number): void {
  volume = Math.min(100, Math.max(0, percent)) / 100;
}
const tones = {
  order: [440, 0.045, "sine"],
  shot: [180, 0.045, "triangle"],
  "heavy-shot": [95, 0.12, "triangle"],
  produced: [620, 0.12, "sine"],
  destroyed: [75, 0.18, "triangle"],
  "attack-alert": [880, 0.16, "sine"],
  "loss-alert": [330, 0.28, "triangle"],
  rally: [523, 0.35, "square"],
} as const;

export function sound(kind: keyof typeof tones): void {
  if (!enabled || volume <= 0) return;
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume();
  const oscillator = context.createOscillator(),
    gain = context.createGain();
  const [frequency, duration, waveform] = tones[kind];
  oscillator.type = waveform;
  oscillator.frequency.setValueAtTime(frequency, context.currentTime);
  oscillator.frequency.exponentialRampToValueAtTime(
    frequency * 0.5,
    context.currentTime + duration,
  );
  // Levels were tuned at full volume; the ramp floor stays below every start.
  const level = (kind === "shot" ? 0.025 : 0.045) * volume;
  gain.gain.setValueAtTime(Math.max(level, 0.0002), context.currentTime);
  gain.gain.exponentialRampToValueAtTime(
    0.0001,
    context.currentTime + duration,
  );
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + duration);
}
