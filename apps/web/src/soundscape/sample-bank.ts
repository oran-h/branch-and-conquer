import { audible, channel, type SoundCategory } from "../audio";
import { SFX_FILES, type SfxFamily } from "./sample-catalog";
import { FLAT_MIX, type SpatialMix } from "./spatial";

type Voice = {
  stop(): void;
  priority: number;
  category: SoundCategory;
};

const buffers = new Map<string, AudioBuffer>();
const failed = new Set<string>();
let loading: Promise<void> | undefined;
const active = new Set<Voice>();

export const MAX_SAMPLE_VOICES = 24;

function baseUrl(path: string): string {
  const root =
    typeof import.meta !== "undefined" && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : "/";
  return `${root}${path.replace(/^\//, "")}`;
}

/** Prefetch every catalogued cue once any audio channel is available. */
export function ensureSamplesLoaded(): void {
  if (loading || typeof fetch === "undefined") return;
  const output = channel("combat") ?? channel("interface");
  if (!output) return;
  const paths = [...new Set(Object.values(SFX_FILES).flat())];
  loading = Promise.all(
    paths.map(async (path) => {
      if (buffers.has(path) || failed.has(path)) return;
      try {
        const response = await fetch(baseUrl(path));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const bytes = await response.arrayBuffer();
        const buffer = await output.context.decodeAudioData(bytes.slice(0));
        buffers.set(path, buffer);
      } catch {
        failed.add(path);
      }
    }),
  ).then(() => undefined);
}

function pickPath(family: SfxFamily): string | undefined {
  const options = SFX_FILES[family];
  if (!options.length) return undefined;
  // Presentation-only variation; does not touch simulation determinism.
  const index = Math.floor(Math.random() * options.length) % options.length;
  return options[index];
}

function stealIfNeeded(priority: number): boolean {
  while (active.size >= MAX_SAMPLE_VOICES) {
    let weakest: Voice | undefined;
    for (const voice of active) {
      if (!weakest || voice.priority < weakest.priority) weakest = voice;
    }
    if (!weakest || weakest.priority > priority) return false;
    weakest.stop();
    active.delete(weakest);
  }
  return true;
}

/**
 * Play one CC0 sample through a mixer category with optional spatial mix.
 * Returns false when muted, unloaded, or the voice pool rejects it.
 */
export function playSample(
  family: SfxFamily,
  mix: SpatialMix = FLAT_MIX,
  priority = mix.gain * 10,
  category: SoundCategory = "combat",
): boolean {
  if (!audible(category) || mix.gain <= 0) return false;
  ensureSamplesLoaded();
  const path = pickPath(family);
  if (!path) return false;
  const buffer = buffers.get(path);
  if (!buffer) return false;
  const output = channel(category);
  if (!output) return false;
  if (!stealIfNeeded(priority)) return false;

  const now = output.context.currentTime;
  const source = output.context.createBufferSource();
  source.buffer = buffer;
  // Tiny rate jitter keeps repeated cues from sounding identical.
  source.playbackRate.value =
    category === "interface"
      ? 0.98 + Math.random() * 0.04
      : 0.96 + Math.random() * 0.08;

  const gain = output.context.createGain();
  const level = category === "interface" ? mix.gain * 0.7 : mix.gain * 0.85;
  gain.gain.setValueAtTime(Math.max(0.0001, level), now);

  let destination: AudioNode = gain;
  let panner: StereoPannerNode | undefined;
  if (
    category === "combat" &&
    typeof output.context.createStereoPanner === "function"
  ) {
    panner = output.context.createStereoPanner();
    panner.pan.setValueAtTime(mix.pan, now);
    gain.connect(panner);
    destination = panner;
  }
  destination.connect(output.input);
  source.connect(gain);

  const voice: Voice = {
    priority,
    category,
    stop: () => {
      try {
        source.stop();
      } catch {
        /* Already ended. */
      }
    },
  };
  active.add(voice);
  source.onended = () => {
    active.delete(voice);
    source.disconnect();
    gain.disconnect();
    panner?.disconnect();
  };
  source.start(now);
  return true;
}

/**
 * Stop active sample voices. Pass a category to clear only that mixer lane
 * (combat mute/pause); omit it to tear down every sample category.
 */
export function stopSampleVoices(category?: SoundCategory): void {
  if (category === undefined) {
    for (const voice of [...active]) voice.stop();
    active.clear();
    return;
  }
  for (const voice of [...active]) {
    if (voice.category !== category) continue;
    voice.stop();
    active.delete(voice);
  }
}

export const sampleVoices = (): number => active.size;
export const sampleBufferCount = (): number => buffers.size;

/** Test helper: inject a decoded buffer without fetching. */
export function installSampleBuffer(path: string, buffer: AudioBuffer): void {
  buffers.set(path, buffer);
  failed.delete(path);
}

export function resetSampleBankForTests(): void {
  stopSampleVoices();
  buffers.clear();
  failed.clear();
  loading = undefined;
}
