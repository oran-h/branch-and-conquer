import { isBuildingKind, isInfantry } from "@bac/content";
import type { EntityKind } from "@bac/shared";
import type { SynthVoice } from "./synth";

export type DestructionClass = "infantry" | "vehicle" | "building";

const crack = (hz: number, duration: number, level: number): SynthVoice => ({
  wave: "noise",
  hz,
  endHz: hz * 0.18,
  duration,
  level,
  filter: hz,
});

const body = (
  hz: number,
  duration: number,
  level: number,
  wave: OscillatorType = "triangle",
): SynthVoice => ({
  wave,
  hz,
  endHz: hz * 0.28,
  duration,
  level,
});

/** Class-specific booms so infantry, vehicles and buildings are distinguishable. */
export const DESTRUCTION_PROFILES: Readonly<
  Record<DestructionClass, readonly SynthVoice[]>
> = {
  infantry: [crack(1600, 0.09, 0.04), body(210, 0.11, 0.028)],
  vehicle: [
    crack(900, 0.2, 0.055),
    body(62, 0.42, 0.07, "sawtooth"),
    { ...crack(480, 0.28, 0.035), delay: 0.05 },
  ],
  building: [
    crack(650, 0.28, 0.06),
    body(42, 0.7, 0.08, "sawtooth"),
    { ...body(90, 0.45, 0.035), delay: 0.08 },
    { ...crack(320, 0.4, 0.03), delay: 0.12 },
  ],
};

/** Small ballistic / splash impacts — separate from destruction booms. */
export const IMPACT_PROFILE: readonly SynthVoice[] = [
  crack(2400, 0.06, 0.032),
  body(140, 0.08, 0.02),
];

/** Ground/armor hit without a full destruction event. */
export const HARD_IMPACT_PROFILE: readonly SynthVoice[] = [
  crack(1800, 0.08, 0.038),
  body(95, 0.12, 0.028, "square"),
];

export function destructionClassFor(
  kind: EntityKind | undefined,
): DestructionClass {
  if (kind === undefined) return "vehicle";
  if (isBuildingKind(kind)) return "building";
  if (isInfantry(kind) || kind === "attack-dog") return "infantry";
  return "vehicle";
}
