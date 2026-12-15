import { registerSoundSamplePlayer } from "../audio";
import { ensureSamplesLoaded, playSample } from "./sample-bank";
import { SOUND_SAMPLE } from "./sample-catalog";
import { FLAT_MIX } from "./spatial";

let registered = false;

/** Wire CC0 interface/combat cue samples into audio.sound(). */
export function registerCombatSamples(): void {
  if (registered) return;
  registered = true;
  registerSoundSamplePlayer((kind) => {
    const mapped = SOUND_SAMPLE[kind];
    if (!mapped) return false;
    ensureSamplesLoaded();
    return playSample(mapped.family, FLAT_MIX, 6, mapped.category);
  });
}
