/**
 * Generated game audio. Every sound flows through a volume channel:
 *
 *   tone → category channel (music / combat / interface) → master → speakers
 *
 * Channel levels come from the player's settings, so moving a slider changes
 * one gain node instead of every sound that uses it.
 */
export type SoundCategory = "music" | "combat" | "interface";
export const SOUND_CATEGORIES: readonly SoundCategory[] = [
  "music",
  "combat",
  "interface",
];

interface Tone {
  frequency: number;
  /** Seconds. */
  duration: number;
  waveform: OscillatorType;
  /** Peak gain, tuned with every volume at 100%. */
  level: number;
  /** Seconds after the sound starts. */
  delay?: number;
  /** Pitch at the end relative to the start; 0.5 gives the short "pew" drop. */
  endRatio?: number;
}

const tone = (
  frequency: number,
  duration: number,
  waveform: OscillatorType,
  level = 0.045,
): Tone => ({ frequency, duration, waveform, level });

const SOUNDS = {
  order: { category: "interface", tones: [tone(440, 0.045, "sine")] },
  // Two bright, steady tones in quick succession: a cash-register "ka-ching".
  purchase: {
    category: "interface",
    tones: [
      {
        frequency: 1568,
        duration: 0.05,
        waveform: "triangle",
        level: 0.035,
        endRatio: 1,
      },
      {
        frequency: 2093,
        duration: 0.22,
        waveform: "sine",
        level: 0.04,
        delay: 0.055,
        endRatio: 0.98,
      },
    ],
  },
  deploy: { category: "interface", tones: [tone(180, 0.16, "triangle", 0.04)] },
  cancel: { category: "interface", tones: [tone(350, 0.1, "sine")] },
  error: { category: "interface", tones: [tone(220, 0.12, "square", 0.025)] },
  produced: { category: "interface", tones: [tone(620, 0.12, "sine")] },
  "attack-alert": { category: "interface", tones: [tone(880, 0.16, "sine")] },
  "loss-alert": { category: "interface", tones: [tone(330, 0.28, "triangle")] },
  storm: { category: "combat", tones: [tone(60, 0.5, "sawtooth")] },
  shot: { category: "combat", tones: [tone(180, 0.045, "triangle", 0.025)] },
  "heavy-shot": { category: "combat", tones: [tone(95, 0.12, "triangle")] },
  destroyed: { category: "combat", tones: [tone(75, 0.18, "triangle")] },
  // Pause-menu restart flash (#714): low burst, then a lingering ear-ring.
  "restart-blast": {
    category: "interface",
    tones: [
      {
        frequency: 58,
        duration: 0.32,
        waveform: "sawtooth",
        level: 0.042,
        endRatio: 0.28,
      },
      {
        frequency: 42,
        duration: 0.48,
        waveform: "triangle",
        level: 0.032,
        delay: 0.04,
        endRatio: 0.35,
      },
      {
        frequency: 3100,
        duration: 2.4,
        waveform: "sine",
        level: 0.011,
        delay: 0.1,
        endRatio: 0.94,
      },
      {
        frequency: 2680,
        duration: 2.85,
        waveform: "sine",
        level: 0.008,
        delay: 0.12,
        endRatio: 0.96,
      },
      {
        frequency: 2350,
        duration: 3.25,
        waveform: "sine",
        level: 0.005,
        delay: 0.18,
        endRatio: 0.97,
      },
    ],
  },
  // Pause-menu lava spread (#824): low rumble, hiss, and staggered pops.
  "restart-lava": {
    category: "interface",
    tones: [
      {
        frequency: 52,
        duration: 5.8,
        waveform: "sawtooth",
        level: 0.03,
        endRatio: 0.72,
      },
      {
        frequency: 42,
        duration: 5.6,
        waveform: "triangle",
        level: 0.022,
        delay: 0.05,
        endRatio: 0.8,
      },
      {
        frequency: 980,
        duration: 4.2,
        waveform: "sawtooth",
        level: 0.009,
        delay: 0.08,
        endRatio: 0.55,
      },
      {
        frequency: 720,
        duration: 3.8,
        waveform: "triangle",
        level: 0.007,
        delay: 0.2,
        endRatio: 1.12,
      },
      { frequency: 165, duration: 0.07, waveform: "sine", level: 0.028 },
      {
        frequency: 130,
        duration: 0.09,
        waveform: "triangle",
        level: 0.024,
        delay: 0.55,
        endRatio: 0.4,
      },
      {
        frequency: 190,
        duration: 0.06,
        waveform: "sine",
        level: 0.026,
        delay: 1.05,
        endRatio: 0.35,
      },
      {
        frequency: 145,
        duration: 0.08,
        waveform: "triangle",
        level: 0.022,
        delay: 1.65,
        endRatio: 0.42,
      },
      {
        frequency: 175,
        duration: 0.07,
        waveform: "sine",
        level: 0.025,
        delay: 2.35,
        endRatio: 0.38,
      },
      {
        frequency: 155,
        duration: 0.09,
        waveform: "triangle",
        level: 0.023,
        delay: 3.05,
        endRatio: 0.4,
      },
      {
        frequency: 168,
        duration: 0.07,
        waveform: "sine",
        level: 0.024,
        delay: 3.85,
        endRatio: 0.36,
      },
      {
        frequency: 142,
        duration: 0.1,
        waveform: "triangle",
        level: 0.021,
        delay: 4.55,
        endRatio: 0.4,
      },
      {
        frequency: 158,
        duration: 0.08,
        waveform: "sine",
        level: 0.022,
        delay: 5.25,
        endRatio: 0.35,
      },
    ],
  },
  // Pause-menu tsunami sweep (#restart-tsunami): surf rumble and foam bursts.
  "restart-tsunami": {
    category: "interface",
    tones: [
      {
        frequency: 88,
        duration: 5,
        waveform: "triangle",
        level: 0.028,
        endRatio: 0.65,
      },
      {
        frequency: 55,
        duration: 4.8,
        waveform: "sine",
        level: 0.02,
        delay: 0.06,
        endRatio: 0.75,
      },
      {
        frequency: 420,
        duration: 3.5,
        waveform: "sawtooth",
        level: 0.008,
        delay: 0.12,
        endRatio: 0.5,
      },
      {
        frequency: 210,
        duration: 0.12,
        waveform: "sine",
        level: 0.03,
        delay: 0.2,
      },
      {
        frequency: 175,
        duration: 0.1,
        waveform: "triangle",
        level: 0.026,
        delay: 1.3,
        endRatio: 0.4,
      },
      {
        frequency: 195,
        duration: 0.11,
        waveform: "sine",
        level: 0.025,
        delay: 2.55,
        endRatio: 0.38,
      },
      {
        frequency: 165,
        duration: 0.1,
        waveform: "triangle",
        level: 0.024,
        delay: 3.8,
        endRatio: 0.42,
      },
    ],
  },
} as const satisfies Record<
  string,
  { category: SoundCategory; tones: readonly Tone[] }
>;
export type SoundKind = keyof typeof SOUNDS;

export function soundCategory(kind: SoundKind): SoundCategory {
  return SOUNDS[kind].category;
}

let enabled = true;
/** Master volume from 0 (silent) to 1. */
let volume = 1;
const categoryVolume: Record<SoundCategory, number> = {
  music: 1,
  combat: 1,
  interface: 1,
};

interface Graph {
  context: AudioContext;
  master: GainNode;
  channels: Record<SoundCategory, GainNode>;
}
let graph: Graph | undefined;

const unit = (percent: number) => Math.min(100, Math.max(0, percent)) / 100;

/** Smoothly moves a gain to its new level, avoiding clicks while dragging. */
function glide(node: GainNode, value: number): void {
  const now = node.context.currentTime;
  node.gain.cancelScheduledValues(now);
  node.gain.setTargetAtTime(value, now, 0.015);
}

function applyLevels(): void {
  if (!graph) return;
  glide(graph.master, enabled ? volume : 0);
  for (const category of SOUND_CATEGORIES)
    glide(graph.channels[category], categoryVolume[category]);
}

export function enableAudio(value: boolean): void {
  enabled = value;
  applyLevels();
}
/** Sets the master volume from a 0–100 setting. */
export function setVolume(percent: number): void {
  volume = unit(percent);
  applyLevels();
}
/** Sets one category's volume from a 0–100 setting. */
export function setCategoryVolume(
  category: SoundCategory,
  percent: number,
): void {
  categoryVolume[category] = unit(percent);
  applyLevels();
}

/**
 * Current gain of the master and each channel (0–1), or undefined before any
 * sound has played. Read-only, for diagnostics and tests.
 */
export function channelLevels():
  Record<SoundCategory | "master", number> | undefined {
  if (!graph) return undefined;
  return {
    master: graph.master.gain.value,
    music: graph.channels.music.gain.value,
    combat: graph.channels.combat.gain.value,
    interface: graph.channels.interface.gain.value,
  };
}

/** Whether a sound in this category would currently be heard. */
export function audible(category: SoundCategory): boolean {
  return enabled && volume > 0 && categoryVolume[category] > 0;
}

/**
 * The shared audio context and the input of a category channel. Creates the
 * context on first use; browsers allow that once the player has interacted.
 */
export function channel(
  category: SoundCategory,
): { context: AudioContext; input: AudioNode } | undefined {
  if (typeof AudioContext === "undefined") return undefined;
  if (!graph) {
    const context = new AudioContext();
    const master = context.createGain();
    master.connect(context.destination);
    const channels = {} as Record<SoundCategory, GainNode>;
    for (const name of SOUND_CATEGORIES) {
      channels[name] = context.createGain();
      channels[name].connect(master);
    }
    graph = { context, master, channels };
    // Start from the settings' levels without a fade-in.
    master.gain.value = enabled ? volume : 0;
    for (const name of SOUND_CATEGORIES)
      channels[name].gain.value = categoryVolume[name];
  }
  if (graph.context.state === "suspended") void graph.context.resume();
  return { context: graph.context, input: graph.channels[category] };
}

/** Optional CC0 sample override registered by the soundscape (avoids import cycles). */
type SoundSamplePlayer = (kind: SoundKind) => boolean;
let soundSamplePlayer: SoundSamplePlayer | undefined;

export function registerSoundSamplePlayer(player: SoundSamplePlayer): void {
  soundSamplePlayer = player;
}

export function sound(kind: SoundKind): void {
  const { category, tones } = SOUNDS[kind];
  if (!audible(category)) return;
  // Prefer CC0 samples for ordinary cues; keep synth for long restart FX
  // and as a load-time fallback.
  if (soundSamplePlayer?.(kind)) return;
  const output = channel(category);
  if (!output) return;
  const { context, input } = output;
  for (const t of tones as readonly Tone[]) {
    const start = context.currentTime + (t.delay ?? 0);
    const end = start + t.duration;
    const oscillator = context.createOscillator(),
      gain = context.createGain();
    oscillator.type = t.waveform;
    oscillator.frequency.setValueAtTime(t.frequency, start);
    oscillator.frequency.exponentialRampToValueAtTime(
      t.frequency * (t.endRatio ?? 0.5),
      end,
    );
    // Volume is applied by the channels, so the ramp floor stays below every start.
    gain.gain.setValueAtTime(t.level, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.connect(gain);
    gain.connect(input);
    oscillator.start(start);
    oscillator.stop(end);
  }
}
