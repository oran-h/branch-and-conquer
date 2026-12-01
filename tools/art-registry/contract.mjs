/**
 * Single art contract for Branch & Conquer entity visuals (#902).
 *
 * Every `EntityKind` must appear here. New kinds added to content/shared fail
 * `art:verify` until registered with bake ownership and required assets (or an
 * explicit pending/exception record).
 *
 * `sheetKey` is the on-disk / baker name when it differs from the EntityKind
 * (e.g. aircraft → attack-helicopter).
 */

/** @typedef {"render-studio" | "legacy-sprite-baker" | "canvas-pending"} BakePipeline */
/** @typedef {"required-pbr" | "legacy-pending" | "canvas-pending"} Compliance */

/**
 * @typedef {object} ArtEntityContract
 * @property {BakePipeline} bake
 * @property {string} [sheetKey]
 * @property {boolean} battlefieldRequired
 * @property {boolean} heroRequired
 * @property {Compliance} compliance
 * @property {{ issue: number, reason: string }} [exception]
 */

/** @type {Readonly<Record<string, ArtEntityContract>>} */
export const ART_CONTRACT = Object.freeze({
  headquarters: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  soldier: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  artillery: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  tank: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  "anti-tank-drone": {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
    exception: {
      issue: 902,
      reason:
        "Current battlefield sheet is one directional row; EntityRenderer droneFlightPose selects a second flight-phase row. waiveConsumerLayout until a two-row bake lands.",
      waiveConsumerLayout: true,
    },
  },
  "shielded-sentinel": {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  aircraft: {
    bake: "render-studio",
    sheetKey: "attack-helicopter",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  harvester: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  "heavy-harvester": {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  turret: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  "sniper-tower": {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  "tunnel-entrance": {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  medic: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  bulldozer: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  "pontoon-bridgelayer": {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: false,
    compliance: "required-pbr",
    exception: {
      issue: 707,
      reason:
        "42° battlefield sheets ship for both teams; dedicated 24° hero still uses the #707 portrait-coverage fallback.",
    },
  },
  "rpg-soldier": {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  grenadier: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  "flame-trooper": {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: false,
    compliance: "required-pbr",
    exception: {
      issue: 902,
      reason:
        "42° battlefield sheet is PBR; dedicated 24° hero still pending (portrait-coverage fallback).",
    },
  },
  port: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  gunboat: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  "jet-ski": {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  warship: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  "machine-gunner": {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  "iron-dome": {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  refinery: {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "required-pbr",
  },
  "repair-depot": {
    bake: "render-studio",
    battlefieldRequired: true,
    heroRequired: false,
    compliance: "required-pbr",
    exception: {
      issue: 902,
      reason:
        "42° battlefield sheet is PBR; dedicated 24° hero still pending (portrait-coverage fallback).",
    },
  },

  // Legacy sprite-baker sheets (migrate to render-studio in follow-ups).
  uav: {
    bake: "legacy-sprite-baker",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "legacy-pending",
    exception: {
      issue: 902,
      reason: "Battlefield sheet still owned by legacy sprite-baker (#589).",
    },
  },
  "troop-transport": {
    bake: "legacy-sprite-baker",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "legacy-pending",
    exception: {
      issue: 902,
      reason: "Battlefield sheet still owned by legacy sprite-baker (#392).",
    },
  },
  "attack-dog": {
    bake: "legacy-sprite-baker",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "legacy-pending",
    exception: {
      issue: 902,
      reason: "Battlefield sheet still owned by legacy sprite-baker (#423).",
    },
  },
  "observation-tower": {
    bake: "legacy-sprite-baker",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "legacy-pending",
    exception: {
      issue: 902,
      reason: "Battlefield sheet still owned by legacy sprite-baker (#351).",
    },
  },
  "crystal-extractor": {
    bake: "legacy-sprite-baker",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "legacy-pending",
    exception: {
      issue: 902,
      reason: "Battlefield sheet still owned by legacy sprite-baker (#350).",
    },
  },
  engineer: {
    bake: "legacy-sprite-baker",
    battlefieldRequired: true,
    heroRequired: true,
    compliance: "legacy-pending",
    exception: {
      issue: 902,
      reason: "Battlefield sheet still owned by legacy sprite-baker (#142).",
    },
  },

  // Canvas PRESENTATION fallbacks until Render Studio assets land.
  scout: {
    bake: "canvas-pending",
    battlefieldRequired: false,
    heroRequired: true,
    compliance: "canvas-pending",
    exception: {
      issue: 902,
      reason: "No battlefield sheet yet; runtime uses PRESENTATION canvas.",
    },
  },
  wall: {
    bake: "canvas-pending",
    battlefieldRequired: false,
    heroRequired: true,
    compliance: "canvas-pending",
    exception: {
      issue: 902,
      reason: "No battlefield sheet yet; runtime uses PRESENTATION canvas.",
    },
  },
  "storm-beacon": {
    bake: "canvas-pending",
    battlefieldRequired: false,
    heroRequired: true,
    compliance: "canvas-pending",
    exception: {
      issue: 902,
      reason: "No battlefield sheet yet; runtime uses PRESENTATION canvas.",
    },
  },
  "flak-truck": {
    bake: "canvas-pending",
    battlefieldRequired: false,
    heroRequired: true,
    compliance: "canvas-pending",
    exception: {
      issue: 902,
      reason:
        "Documented outside the PBR roster; runtime uses PRESENTATION canvas.",
    },
  },
  "attack-jeep": {
    bake: "canvas-pending",
    battlefieldRequired: false,
    heroRequired: true,
    compliance: "canvas-pending",
    exception: {
      issue: 902,
      reason: "No battlefield sheet yet; runtime uses PRESENTATION canvas.",
    },
  },
  "cryo-trooper": {
    bake: "canvas-pending",
    battlefieldRequired: false,
    heroRequired: false,
    compliance: "canvas-pending",
    exception: {
      issue: 902,
      reason:
        "No battlefield sheet or dedicated 24° hero yet; canvas / portrait fallback.",
    },
  },
  thief: {
    bake: "canvas-pending",
    battlefieldRequired: false,
    heroRequired: true,
    compliance: "canvas-pending",
    exception: {
      issue: 902,
      reason: "No battlefield sheet yet; runtime uses PRESENTATION canvas.",
    },
  },
});

/** Sheet names that must stay under Render Studio ownership. */
export const PBR_PROTECTED_SHEETS = Object.freeze([
  "tank",
  "harvester",
  "headquarters",
  "soldier",
  "medic",
  "rpg-soldier",
  "grenadier",
  "machine-gunner",
  "flame-trooper",
  "shielded-sentinel",
  "heavy-harvester",
  "artillery",
  "bulldozer",
  "pontoon-bridgelayer",
  "attack-helicopter",
  "anti-tank-drone",
  "drone",
  "gunboat",
  "jet-ski",
  "warship",
  "turret",
  "sniper-tower",
  "iron-dome",
  "refinery",
  "port",
  "tunnel-entrance",
  "repair-depot",
  "pines",
  "granite-rocks",
  "crystals",
  "portraits",
]);

export function sheetKeyFor(kind, contract = ART_CONTRACT[kind]) {
  return contract?.sheetKey ?? kind;
}
