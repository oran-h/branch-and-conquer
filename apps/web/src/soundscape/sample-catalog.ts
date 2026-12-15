import type { EntityKind } from "@bac/shared";
import type { SoundCategory, SoundKind } from "../audio";
import type { DestructionClass } from "./destruction-profiles";

/** Sample families under public/audio/sfx (combat + interface). */
export type SfxFamily =
  | "rifle"
  | "mg"
  | "cannon"
  | "artillery"
  | "rocket"
  | "explode-small"
  | "explode-medium"
  | "explode-large"
  | "impact"
  | "ui-order"
  | "ui-purchase"
  | "ui-deploy"
  | "ui-cancel"
  | "ui-error"
  | "ui-produced"
  | "ui-alert"
  | "ui-loss"
  | "ui-click";

/** Paths relative to the site base URL (Vite public/). */
export const SFX_FILES: Readonly<Record<SfxFamily, readonly string[]>> = {
  rifle: ["audio/sfx/rifle-01.ogg", "audio/sfx/rifle-02.ogg"],
  mg: ["audio/sfx/mg-01.ogg", "audio/sfx/rifle-02.ogg"],
  cannon: ["audio/sfx/cannon-01.ogg", "audio/sfx/cannon-02.ogg"],
  artillery: ["audio/sfx/artillery-01.ogg", "audio/sfx/explode-l-01.ogg"],
  rocket: ["audio/sfx/rocket-01.ogg", "audio/sfx/cannon-02.ogg"],
  "explode-small": ["audio/sfx/explode-s-01.ogg", "audio/sfx/explode-s-02.ogg"],
  "explode-medium": [
    "audio/sfx/explode-m-01.ogg",
    "audio/sfx/explode-m-02.ogg",
  ],
  "explode-large": ["audio/sfx/explode-l-01.ogg", "audio/sfx/explode-l-02.ogg"],
  impact: ["audio/sfx/impact-01.ogg", "audio/sfx/impact-02.ogg"],
  "ui-order": ["audio/sfx/ui-order.wav"],
  "ui-purchase": ["audio/sfx/ui-purchase.wav"],
  "ui-deploy": ["audio/sfx/ui-deploy.wav"],
  "ui-cancel": ["audio/sfx/ui-cancel.wav"],
  "ui-error": ["audio/sfx/ui-error.wav"],
  "ui-produced": ["audio/sfx/ui-produced.wav"],
  "ui-alert": ["audio/sfx/ui-alert.wav"],
  "ui-loss": ["audio/sfx/ui-loss.wav"],
  "ui-click": ["audio/sfx/ui-click.wav"],
};

/** Map generated UI/combat cue kinds onto sample families + mixer category. */
export const SOUND_SAMPLE: Partial<
  Record<SoundKind, { family: SfxFamily; category: SoundCategory }>
> = {
  order: { family: "ui-order", category: "interface" },
  purchase: { family: "ui-purchase", category: "interface" },
  deploy: { family: "ui-deploy", category: "interface" },
  cancel: { family: "ui-cancel", category: "interface" },
  error: { family: "ui-error", category: "interface" },
  produced: { family: "ui-produced", category: "interface" },
  "attack-alert": { family: "ui-alert", category: "interface" },
  "loss-alert": { family: "ui-loss", category: "interface" },
  // Legacy flat combat cues (prefer observed spatial paths when available).
  shot: { family: "rifle", category: "combat" },
  "heavy-shot": { family: "cannon", category: "combat" },
  destroyed: { family: "explode-medium", category: "combat" },
  // Keep long restart cinematics on synth; storm uses combat samples.
  storm: { family: "explode-large", category: "combat" },
};

export function weaponFamily(
  kind: EntityKind | undefined,
): SfxFamily | undefined {
  if (kind === undefined) return "rifle";
  switch (kind) {
    case "soldier":
    case "medic":
    case "shielded-sentinel":
    case "sniper-tower":
    case "jet-ski":
      return "rifle";
    case "machine-gunner":
    case "turret":
    case "attack-jeep":
    case "flak-truck":
    case "aircraft":
      return "mg";
    case "tank":
    case "gunboat":
    case "warship":
    case "uav":
      return "cannon";
    case "artillery":
      return "artillery";
    case "rpg-soldier":
    case "grenadier":
    case "iron-dome":
      return "rocket";
    case "cryo-trooper":
    case "flame-trooper":
    case "attack-dog":
      return "rifle";
    default:
      return undefined;
  }
}

export function destructionFamily(klass: DestructionClass): SfxFamily {
  if (klass === "infantry") return "explode-small";
  if (klass === "vehicle") return "explode-medium";
  return "explode-large";
}
