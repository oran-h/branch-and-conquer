import type { BattleEvent, EntityKind } from "@bac/shared";
import type { SynthVoice } from "./synth";
const crack = (hz: number, duration: number, level = 0.055): SynthVoice => ({
  wave: "noise",
  hz,
  endHz: hz * 0.22,
  duration,
  level,
});
const body = (hz: number, duration: number, level = 0.045): SynthVoice => ({
  wave: "triangle",
  hz,
  endHz: hz * 0.3,
  duration,
  level,
});
/** Every current kind is explicit: new content must choose a cue or remain unarmed. */
export const WEAPON_PROFILES: Readonly<
  Record<EntityKind, readonly SynthVoice[] | null>
> = {
  soldier: [crack(2800, 0.07), body(170, 0.06, 0.025)],
  "machine-gunner": [
    crack(3000, 0.045, 0.038),
    { ...crack(2700, 0.04, 0.032), delay: 0.06 },
    body(190, 0.07, 0.022),
  ],
  "shielded-sentinel": [crack(1700, 0.11), body(120, 0.1, 0.035)],
  medic: [crack(4300, 0.035, 0.032), body(360, 0.045, 0.018)],
  tank: [crack(1100, 0.22, 0.065), body(78, 0.36, 0.075)],
  artillery: [crack(700, 0.36, 0.075), body(48, 0.65, 0.08)],
  turret: [
    crack(3500, 0.05, 0.04),
    { ...crack(3200, 0.045, 0.035), delay: 0.045 },
  ],
  "sniper-tower": [crack(6500, 0.08, 0.06), body(220, 0.16, 0.03)],
  "iron-dome": [
    crack(2200, 0.48, 0.06),
    { wave: "sawtooth", hz: 180, endHz: 720, duration: 0.3, level: 0.035 },
  ],
  aircraft: [
    crack(5000, 0.035, 0.035),
    { ...crack(4800, 0.03, 0.03), delay: 0.04 },
    body(280, 0.08, 0.02),
  ],
  "rpg-soldier": [crack(900, 0.35, 0.055), body(95, 0.25, 0.045)],
  // A dog's bite (#423): a short, low snap.
  "attack-dog": [body(240, 0.05, 0.02)],
  "cryo-trooper": [crack(3900, 0.16, 0.03), body(540, 0.12, 0.026)],
  "flame-trooper": [crack(420, 0.18, 0.045)],
  grenadier: [body(250, 0.1, 0.055), crack(550, 0.1, 0.025)],
  gunboat: [crack(1400, 0.19, 0.06), body(65, 0.43, 0.065)],
  "jet-ski": [crack(3100, 0.055, 0.04), body(230, 0.045, 0.022)],
  warship: [crack(800, 0.3, 0.07), body(52, 0.55, 0.075)],
  "flak-truck": [
    crack(2400, 0.08, 0.045),
    { ...crack(2100, 0.07, 0.04), delay: 0.06 },
    body(130, 0.12, 0.03),
  ],
  uav: [crack(1250, 0.16, 0.04), body(100, 0.2, 0.04)],
  headquarters: null,
  scout: null,
  harvester: null,
  "heavy-harvester": null,
  bulldozer: null,
  port: null,
  refinery: null,
  "storm-beacon": null,
  "crystal-extractor": null,
  // Unarmed (#142).
  engineer: null,
  // Unarmed (#830).
  thief: null,
  "observation-tower": null,
  "repair-depot": null,
  "tunnel-entrance": null,
  "anti-tank-drone": null,
  wall: null,
  "troop-transport": null,
  "attack-jeep": [crack(3000, 0.045, 0.038), body(190, 0.07, 0.022)],
};
/** A hidden source receives no kind-specific fingerprint. */
export const UNKNOWN_SHOT: readonly SynthVoice[] = [crack(800, 0.055, 0.022)];
export function observedShooter(
  event: Pick<BattleEvent, "entityId" | "hit">,
  known: ReadonlyMap<number, EntityKind>,
): EntityKind | undefined {
  if (event.entityId <= 0) return undefined;
  return event.hit?.shooterKind ?? known.get(event.entityId);
}
