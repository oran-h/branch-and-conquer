import type { EntityKind } from "@bac/shared";
import { audible, channel } from "../audio";
import {
  DESTRUCTION_PROFILES,
  HARD_IMPACT_PROFILE,
  IMPACT_PROFILE,
  destructionClassFor,
  type DestructionClass,
} from "./destruction-profiles";
import { ensureSamplesLoaded, playSample } from "./sample-bank";
import { destructionFamily } from "./sample-catalog";
import { FLAT_MIX, type SpatialMix } from "./spatial";
import { synthesize, type SynthHandle, type SynthVoice } from "./synth";

export const MAX_EXPLOSION_VOICES = 8;
export const MAX_IMPACT_VOICES = 8;

type Slot = {
  handle: SynthHandle;
  priority: number;
};

const explosions = new Set<Slot>();
const impacts = new Set<Slot>();

function playVoices(
  pool: Set<Slot>,
  max: number,
  voices: readonly SynthVoice[],
  mix: SpatialMix,
  priority: number,
): boolean {
  if (!audible("combat") || voices.length === 0) return false;
  const output = channel("combat");
  if (!output) return false;
  const now = output.context.currentTime;

  while (pool.size >= max) {
    let weakest: Slot | undefined;
    for (const slot of pool) {
      if (!weakest || slot.priority < weakest.priority) weakest = slot;
    }
    if (!weakest || weakest.priority > priority) return false;
    weakest.handle.stop();
    pool.delete(weakest);
  }

  let destination: AudioNode = output.input;
  let panner: StereoPannerNode | undefined;
  if (typeof output.context.createStereoPanner === "function") {
    panner = output.context.createStereoPanner();
    panner.pan.setValueAtTime(mix.pan, now);
    panner.connect(output.input);
    destination = panner;
  }

  const local = new Set<SynthHandle>();
  const slot: Slot = {
    priority,
    handle: {
      stop: () => {
        for (const handle of local) handle.stop();
        local.clear();
        pool.delete(slot);
        if (panner) {
          try {
            panner.disconnect();
          } catch {
            /* Already torn down. */
          }
        }
      },
    },
  };
  pool.add(slot);

  for (const voice of voices) {
    const scaled: SynthVoice = { ...voice, level: voice.level * mix.gain };
    const handle = synthesize(output.context, destination, scaled, now, () => {
      local.delete(handle);
      if (local.size === 0) {
        pool.delete(slot);
        if (panner) {
          try {
            panner.disconnect();
          } catch {
            /* Already torn down. */
          }
        }
      }
    });
    local.add(handle);
  }
  return true;
}

export function explosionPriority(
  mix: SpatialMix,
  klass: DestructionClass,
): number {
  const classWeight = klass === "building" ? 3 : klass === "vehicle" ? 2 : 1;
  return mix.gain * 10 + classWeight;
}

export function playDestructionSound(
  kind: EntityKind | undefined,
  mix: SpatialMix = FLAT_MIX,
): boolean {
  const klass = destructionClassFor(kind);
  const priority = explosionPriority(mix, klass);
  ensureSamplesLoaded();
  if (playSample(destructionFamily(klass), mix, priority + 2)) return true;
  return playVoices(
    explosions,
    MAX_EXPLOSION_VOICES,
    DESTRUCTION_PROFILES[klass],
    mix,
    priority,
  );
}

export function playImpactSound(
  hard: boolean,
  mix: SpatialMix = FLAT_MIX,
): boolean {
  const priority = mix.gain * 8 + (hard ? 1.5 : 0.5);
  ensureSamplesLoaded();
  if (playSample("impact", mix, priority + 1)) return true;
  return playVoices(
    impacts,
    MAX_IMPACT_VOICES,
    hard ? HARD_IMPACT_PROFILE : IMPACT_PROFILE,
    mix,
    priority,
  );
}

export function playStormSound(mix: SpatialMix = FLAT_MIX): boolean {
  const priority = explosionPriority(mix, "building") + 1;
  ensureSamplesLoaded();
  if (playSample("explode-large", mix, priority + 2)) return true;
  return playVoices(
    explosions,
    MAX_EXPLOSION_VOICES,
    DESTRUCTION_PROFILES.building,
    mix,
    priority,
  );
}

export function stopWorldCombatSounds(): void {
  for (const slot of [...explosions]) slot.handle.stop();
  for (const slot of [...impacts]) slot.handle.stop();
  explosions.clear();
  impacts.clear();
}

export const explosionVoices = (): number => explosions.size;
export const impactVoices = (): number => impacts.size;
