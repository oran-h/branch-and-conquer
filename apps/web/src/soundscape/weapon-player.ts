import type { EntityKind } from "@bac/shared";
import { audible, channel } from "../audio";
import { synthesize, type SynthHandle } from "./synth";
import { UNKNOWN_SHOT, WEAPON_PROFILES } from "./weapon-profiles";

export const MAX_WEAPON_VOICES = 24;
const active = new Set<SynthHandle>();
let windowAt = -1,
  played = 0;
let last = new Map<string, number>();

export function playFiringSound(kind: EntityKind | undefined): boolean {
  const profile = kind === undefined ? UNKNOWN_SHOT : WEAPON_PROFILES[kind];
  if (!profile || !audible("combat")) return false;
  const output = channel("combat");
  if (!output) return false;
  const now = output.context.currentTime;
  if (now < windowAt || now - windowAt >= 0.1) {
    windowAt = now;
    played = 0;
  }
  const key = kind ?? "unknown";
  if (
    played >= 6 ||
    active.size + profile.length > MAX_WEAPON_VOICES ||
    now - (last.get(key) ?? -Infinity) < 0.032
  )
    return false;
  played++;
  last.set(key, now);
  for (const voice of profile) {
    const handle = synthesize(output.context, output.input, voice, now, () =>
      active.delete(handle),
    );
    active.add(handle);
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
