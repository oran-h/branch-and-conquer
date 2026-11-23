import { audible, channel } from "./audio";

/**
 * Generated background music: a looping eight-bar minor progression with a
 * bass line and an arpeggio, scheduled slightly ahead with Web Audio so the
 * timing stays steady even when frames are slow.
 */

/** "stopped" rewinds to the start of the loop; "paused" resumes where it left off. */
export type MusicMode = "playing" | "paused" | "stopped";

/** Decides what the music should do from the match's presentation state. */
export function musicMode(match: {
  started: boolean;
  paused: boolean;
  outcome: string;
  /** The settings dialog pauses the match, but music keeps playing so the player can hear volume changes. */
  settingsOpen?: boolean;
}): MusicMode {
  if (!match.started || match.outcome !== "playing") return "stopped";
  if (match.paused && !match.settingsOpen) return "paused";
  return "playing";
}

const BEATS_PER_MINUTE = 92;
/** One step is an eighth note. */
export const STEP_SECONDS = 60 / BEATS_PER_MINUTE / 2;
const STEPS_PER_BAR = 8;

/** Chords as MIDI note numbers: bass root and three arpeggio notes. */
const PROGRESSION: readonly { bass: number; chord: readonly number[] }[] = [
  { bass: 45, chord: [57, 60, 64] }, // A minor
  { bass: 41, chord: [53, 57, 60] }, // F major
  { bass: 48, chord: [55, 60, 64] }, // C major
  { bass: 43, chord: [55, 59, 62] }, // G major
  { bass: 45, chord: [57, 60, 64] }, // A minor
  { bass: 41, chord: [53, 57, 60] }, // F major
  { bass: 38, chord: [53, 57, 62] }, // D minor
  { bass: 40, chord: [56, 59, 64] }, // E major, leading back to A minor
];
/** Arpeggio order per bar; index 3 is the chord's lowest note an octave up. */
const ARPEGGIO = [0, 1, 2, 3, 2, 1, 2, 1] as const;

export const LOOP_STEPS = PROGRESSION.length * STEPS_PER_BAR;

export interface MusicNote {
  midi: number;
  voice: "bass" | "arpeggio";
  /** Length in steps. */
  steps: number;
}

/** The notes that start on a step of the loop. Pure, so it can be tested. */
export function notesAt(step: number): MusicNote[] {
  const position = ((step % LOOP_STEPS) + LOOP_STEPS) % LOOP_STEPS;
  const bar = PROGRESSION[Math.floor(position / STEPS_PER_BAR)]!;
  const inBar = position % STEPS_PER_BAR;
  const index = ARPEGGIO[inBar]!;
  const notes: MusicNote[] = [
    {
      midi: index === 3 ? bar.chord[0]! + 12 : bar.chord[index]!,
      voice: "arpeggio",
      steps: 1,
    },
  ];
  // Bass on beats one and three.
  if (inBar % 4 === 0) notes.push({ midi: bar.bass, voice: "bass", steps: 4 });
  return notes;
}

export const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

const VOICES = {
  bass: { waveform: "triangle", level: 0.07 },
  arpeggio: { waveform: "sine", level: 0.03 },
} as const satisfies Record<
  MusicNote["voice"],
  { waveform: OscillatorType; level: number }
>;

/** How far ahead notes are scheduled, and how often the scheduler runs. */
const LOOKAHEAD_SECONDS = 0.2;
const SCHEDULE_MS = 50;
const FADE_SECONDS = 0.08;

let mode: MusicMode = "stopped";
let step = 0;
let nextNoteTime = 0;
let timer: ReturnType<typeof setInterval> | undefined;
/** Fades the music in and out on pause without touching the volume settings. */
let fader: GainNode | undefined;

function play(context: AudioContext, note: MusicNote, at: number): void {
  const voice = VOICES[note.voice];
  const end = at + note.steps * STEP_SECONDS * 0.95;
  const oscillator = context.createOscillator(),
    gain = context.createGain();
  oscillator.type = voice.waveform;
  oscillator.frequency.setValueAtTime(frequency(note.midi), at);
  // Short attack, then a natural decay.
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(voice.level, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  oscillator.connect(gain);
  gain.connect(fader!);
  oscillator.start(at);
  oscillator.stop(end);
}

function schedule(): void {
  const output = channel("music");
  if (!output || !fader) return;
  const { context } = output;
  // Hidden tabs throttle timers; skip instead of piling up late notes.
  if (typeof document !== "undefined" && document.hidden) {
    nextNoteTime = 0;
    return;
  }
  if (nextNoteTime < context.currentTime)
    nextNoteTime = context.currentTime + 0.05;
  while (nextNoteTime < context.currentTime + LOOKAHEAD_SECONDS) {
    for (const note of notesAt(step)) play(context, note, nextNoteTime);
    step = (step + 1) % LOOP_STEPS;
    nextNoteTime += STEP_SECONDS;
  }
}

function start(): void {
  const output = channel("music");
  if (!output) return;
  // A fresh fader per run: notes scheduled ahead by an earlier run stay on
  // the old, fading fader instead of overlapping the new loop.
  fader = output.context.createGain();
  fader.connect(output.input);
  nextNoteTime = 0;
  schedule();
  timer = setInterval(schedule, SCHEDULE_MS);
}

function halt(): void {
  clearInterval(timer);
  timer = undefined;
  const old = fader;
  fader = undefined;
  if (!old) return;
  // Fade out the notes that were already scheduled ahead, then detach.
  old.gain.setTargetAtTime(0, old.context.currentTime, FADE_SECONDS / 3);
  setTimeout(
    () => old.disconnect(),
    (LOOKAHEAD_SECONDS + FADE_SECONDS) * 1000 + 100,
  );
}

/**
 * Call every frame with the desired mode. Music only runs while it can be
 * heard, so muting or a 0% music volume costs nothing.
 */
export function updateMusic(next: MusicMode): void {
  if (next === "stopped") step = 0;
  const running = next === "playing" && audible("music");
  if (running && !timer) start();
  else if (!running && timer) halt();
  mode = next;
}

/** The current mode, for diagnostics and tests. */
export function currentMusicMode(): MusicMode {
  return mode;
}

/** Whether notes are being scheduled right now; false when muted or not playing. */
export function musicRunning(): boolean {
  return timer !== undefined;
}
