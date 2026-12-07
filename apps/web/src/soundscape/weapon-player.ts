import type { EntityKind } from "@bac/shared";
import { audible, channel } from "../audio";
import { ensureSamplesLoaded, playSample } from "./sample-bank";
import { weaponFamily } from "./sample-catalog";
import { FLAT_MIX, type SpatialMix } from "./spatial";
import { synthesize, type SynthHandle, type SynthVoice } from "./synth";
import { UNKNOWN_SHOT, WEAPON_PROFILES } from "./weapon-profiles";

export const MAX_WEAPON_VOICES = 24;
const active = new Set<SynthHandle>();
let windowAt = -1,
  played = 0;
let last = new Map<string, number>();

export function playFiringSound(
  kind: EntityKind | undefined,
  mix: SpatialMix = FLAT_MIX,
): boolean {
  if (!audible("combat") || mix.gain <= 0) return false;
  ensureSamplesLoaded();
  const output = channel("combat");
  if (!output) return false;
  const now = output.context.currentTime;
  if (now < windowAt || now - windowAt >= 0.1) {
    windowAt = now;
    played = 0;
  }
  const key = kind ?? "unknown";
  if (played >= 6 || now - (last.get(key) ?? -Infinity) < 0.032) return false;

  const family = weaponFamily(kind);
  if (family && playSample(family, mix, mix.gain * 10 + 1)) {
    played++;
    last.set(key, now);
    return true;
  }

  // Fallback: original synth profiles while samples load or for unarmed kinds.
  const profile = kind === undefined ? UNKNOWN_SHOT : WEAPON_PROFILES[kind];
  if (!profile) return false;
  if (active.size + profile.length > MAX_WEAPON_VOICES) return false;
  played++;
  last.set(key, now);

  let destination: AudioNode = output.input;
  let panner: StereoPannerNode | undefined;
  if (typeof output.context.createStereoPanner === "function") {
    panner = output.context.createStereoPanner();
    panner.pan.setValueAtTime(mix.pan, now);
    panner.connect(output.input);
    destination = panner;
  }
  const local = new Set<SynthHandle>();

  for (const voice of profile) {
    const scaled: SynthVoice = { ...voice, level: voice.level * mix.gain };
    const handle = synthesize(output.context, destination, scaled, now, () => {
      active.delete(handle);
      local.delete(handle);
      if (local.size === 0 && panner) {
        try {
          panner.disconnect();
        } catch {
          /* Already torn down. */
        }
      }
    });
    active.add(handle);
    local.add(handle);
  }
  return true;
}

/** Pause/mute/restart cannot leave a long cannon tail or future burst behind. */
export function stopFiringSounds(): void {
  for (const handle of active) handle.stop();
  active.clear();
  last = new Map();
  windowAt = -1;
  played = 0;
}
export const firingVoices = (): number => active.size;
