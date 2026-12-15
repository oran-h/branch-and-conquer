import type Phaser from "phaser";
import type { EntityKind, PlayerId, Point } from "@bac/shared";
import { WORLD_TO_SCREEN } from "../../rendering/metrics";
import { altitudeOf } from "../presentation";
import { DIRECTIONS, directionFrame } from "./direction";
import harvester0 from "./harvester-0.png";
import harvester1 from "./harvester-1.png";
import heavyHarvester0 from "./heavy-harvester-0.png";
import heavyHarvester1 from "./heavy-harvester-1.png";
import headquarters0 from "./headquarters-0.png";
import headquarters1 from "./headquarters-1.png";
import soldier0 from "./soldier-0.png";
import soldier1 from "./soldier-1.png";
import soldierUpgraded0 from "./soldier-upgraded-0.png";
import soldierUpgraded1 from "./soldier-upgraded-1.png";
import drone0 from "./anti-tank-drone-0.png";
import drone1 from "./anti-tank-drone-1.png";
import tank0 from "./tank-0.png";
import helicopter0 from "./attack-helicopter-0.png";
import helicopter1 from "./attack-helicopter-1.png";
import uav0 from "./uav-0.png";
import uav1 from "./uav-1.png";
import troopTransport0 from "./troop-transport-0.png";
import troopTransport1 from "./troop-transport-1.png";
import attackDog0 from "./attack-dog-0.png";
import attackDog1 from "./attack-dog-1.png";
import engineer0 from "./engineer-0.png";
import engineer1 from "./engineer-1.png";
import scout0 from "./scout-0.png";
import scout1 from "./scout-1.png";
import cryoTrooper0 from "./cryo-trooper-0.png";
import cryoTrooper1 from "./cryo-trooper-1.png";
import thief0 from "./thief-0.png";
import thief1 from "./thief-1.png";
import attackJeep0 from "./attack-jeep-0.png";
import attackJeep1 from "./attack-jeep-1.png";
import flakTruck0 from "./flak-truck-0.png";
import flakTruck1 from "./flak-truck-1.png";
import wall0 from "./wall-0.png";
import wall1 from "./wall-1.png";
import stormBeacon0 from "./storm-beacon-0.png";
import stormBeacon1 from "./storm-beacon-1.png";
import tank1 from "./tank-1.png";
import medic0 from "./medic-0.png";
import medic1 from "./medic-1.png";
import flameTrooper0 from "./flame-trooper-0.png";
import flameTrooper1 from "./flame-trooper-1.png";
import machineGunner0 from "./machine-gunner-0.png";
import machineGunner1 from "./machine-gunner-1.png";
import rpgSoldier0 from "./rpg-soldier-0.png";
import rpgSoldier1 from "./rpg-soldier-1.png";
import grenadier0 from "./grenadier-0.png";
import grenadier1 from "./grenadier-1.png";
import gunboat0 from "./gunboat-0.png";
import gunboat1 from "./gunboat-1.png";
import jetSki0 from "./jet-ski-0.png";
import jetSki1 from "./jet-ski-1.png";
import warship0 from "./warship-0.png";
import warship1 from "./warship-1.png";
import port0 from "./port-0.png";
import port1 from "./port-1.png";
import shieldedSentinel0 from "./shielded-sentinel-0.png";
import shieldedSentinel1 from "./shielded-sentinel-1.png";
import shieldedSentinelUpgraded0 from "./shielded-sentinel-upgraded-0.png";
import shieldedSentinelUpgraded1 from "./shielded-sentinel-upgraded-1.png";
import artillery0 from "./artillery-0.png";
import artillery1 from "./artillery-1.png";
import bulldozer0 from "./bulldozer-0.png";
import bulldozer1 from "./bulldozer-1.png";
import pontoonBridgelayer0 from "./pontoon-bridgelayer-0.png";
import pontoonBridgelayer1 from "./pontoon-bridgelayer-1.png";
import turret0 from "./turret-0.png";
import turret1 from "./turret-1.png";
import sniperTower0 from "./sniper-tower-0.png";
import sniperTower1 from "./sniper-tower-1.png";
import tunnelEntrance0 from "./tunnel-entrance-0.png";
import tunnelEntrance1 from "./tunnel-entrance-1.png";
import ironDome0 from "./iron-dome-0.png";
import ironDome1 from "./iron-dome-1.png";
import refinery0 from "./refinery-0.png";
import refinery1 from "./refinery-1.png";
import repairDepot0 from "./repair-depot-0.png";
import repairDepot1 from "./repair-depot-1.png";
import observationTower0 from "./observation-tower-0.png";
import observationTower1 from "./observation-tower-1.png";
import crystalExtractor0 from "./crystal-extractor-0.png";
import crystalExtractor1 from "./crystal-extractor-1.png";
import terrain from "./terrain.png";
import mossRocks from "./moss-rocks.png";
import graniteRocks from "./granite-rocks.png";
import pines from "./pines.png";
import crystals from "./crystals.png";
import strikeDrone0 from "./drone-0.png";
import strikeDrone1 from "./drone-1.png";
import portraits0 from "./portraits-0.png";
import portraits1 from "./portraits-1.png";
import portraitsUpgraded0 from "./portraits-upgraded-0.png";
import portraitsUpgraded1 from "./portraits-upgraded-1.png";
import recon0 from "./recon-0.png";
import recon1 from "./recon-1.png";

/**
 * Pre-rendered 3D sprites. Sheets are baked offline by tools/sprite-baker from
 * glTF models. Each team has a sheet. Row zero holds the default headings,
 * clockwise from the right. Sentinel run poses occupy the following rows.
 */
export { DIRECTIONS, directionFrame };

interface EntitySheet {
  urls: Record<PlayerId, string>;
  /** Size of one frame in the sheet, in pixels. */
  frame: number;
  /** True when the sheet has one frame per direction; false for one frame. */
  directional: boolean;
  /**
   * True for a standing figure whose position is at its feet; false for a
   * vehicle or building whose position is the middle of its footprint.
   */
  standing: boolean;
  /** Size of one frame on screen at zoom 1. */
  displaySize: number;
  /** Where the entity's position is inside a frame (from the baker's output). */
  origin: { x: number; y: number };
  /** Height on screen above the position, for the health bar. */
  height: number;
  /**
   * Where the drawn gun's muzzle is in each direction's frame, as 0..1
   * fractions like `origin` (from the baker's output), so a shot leaves the
   * end of the barrel. Without it a shot leaves the position.
   */
  muzzles?: readonly (readonly [number, number])[];
  /**
   * True when a click anywhere on the sprite's visible pixels selects or
   * targets the entity, in addition to its hit radius around the position.
   * Used for a building or vehicle whose drawing rises far above its position.
   */
  silhouette?: boolean;
  /**
   * The direction frame a portrait uses when the kind has no dedicated
   * portrait; 4 by default. A low animal reads best from a 3/4 view (#423).
   */
  portraitDirection?: number;
}

const SHEETS: Partial<Record<EntityKind, EntitySheet>> = {
  "anti-tank-drone": {
    urls: { 0: drone0, 1: drone1 },
    frame: 96,
    directional: true,
    standing: false,
    displaySize: 84,
    origin: { x: 0.5, y: 0.602 },
    height: 24,
    silhouette: true,
  },
  soldier: {
    urls: { 0: soldier0, 1: soldier1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 84,
    origin: { x: 0.5, y: 0.733 },
    height: 44,
  },
  grenadier: {
    urls: { 0: grenadier0, 1: grenadier1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 88,
    origin: { x: 0.5, y: 0.725 },
    height: 44,
  },
  scout: {
    urls: { 0: scout0, 1: scout1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 84,
    origin: { x: 0.5, y: 0.733 },
    height: 44,
  },
  "cryo-trooper": {
    urls: { 0: cryoTrooper0, 1: cryoTrooper1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 88,
    origin: { x: 0.5, y: 0.715 },
    height: 44,
  },
  thief: {
    urls: { 0: thief0, 1: thief1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 82,
    origin: { x: 0.5, y: 0.733 },
    height: 42,
  },
  "attack-jeep": {
    urls: { 0: attackJeep0, 1: attackJeep1 },
    frame: 96,
    directional: true,
    standing: false,
    displaySize: 86,
    origin: { x: 0.5, y: 0.594 },
    height: 24,
    silhouette: true,
  },
  "flak-truck": {
    urls: { 0: flakTruck0, 1: flakTruck1 },
    frame: 128,
    directional: true,
    standing: false,
    displaySize: 112,
    origin: { x: 0.5, y: 0.621 },
    height: 36,
    silhouette: true,
  },
  wall: {
    urls: { 0: wall0, 1: wall1 },
    frame: 96,
    directional: false,
    standing: false,
    displaySize: 58,
    origin: { x: 0.5, y: 0.639 },
    height: 28,
    silhouette: true,
  },
  "storm-beacon": {
    urls: { 0: stormBeacon0, 1: stormBeacon1 },
    frame: 160,
    directional: false,
    standing: false,
    displaySize: 132,
    origin: { x: 0.5, y: 0.693 },
    height: 74,
    silhouette: true,
  },
  // The Attack Dog (#423): a small animal, baked from a model built in code.
  "attack-dog": {
    urls: { 0: attackDog0, 1: attackDog1 },
    frame: 96,
    directional: true,
    standing: false,
    displaySize: 64,
    origin: { x: 0.5, y: 0.615 },
    height: 16,
    silhouette: true,
    portraitDirection: 1,
  },
  // The Engineer (#142): an unarmed figure in a team-painted vest.
  engineer: {
    urls: { 0: engineer0, 1: engineer1 },
    frame: 96,
    directional: true,
    standing: false,
    displaySize: 70,
    origin: { x: 0.5, y: 0.643 },
    height: 34,
    silhouette: true,
    portraitDirection: 1,
  },
  // The Troop Transport (#392): a ground jeep, drawn like the other vehicles.
  "troop-transport": {
    urls: { 0: troopTransport0, 1: troopTransport1 },
    frame: 96,
    directional: true,
    standing: false,
    displaySize: 84,
    origin: { x: 0.5, y: 0.557 },
    height: 22,
    silhouette: true,
  },
  "shielded-sentinel": {
    urls: { 0: shieldedSentinel0, 1: shieldedSentinel1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 91,
    origin: { x: 0.5, y: 0.722 },
    height: 46,
  },
  tank: {
    urls: { 0: tank0, 1: tank1 },
    frame: 160,
    directional: true,
    standing: false,
    displaySize: 152,
    origin: { x: 0.5, y: 0.571 },
    height: 44,
    silhouette: true,
  },
  // Baked by the render studio from the shared soldier rig (#749), so it
  // stays upright in every direction like the other infantry. The wider view
  // fits the flamethrower wand; `muzzles` is where its nozzle ends in each
  // direction, so the flame starts there.
  "flame-trooper": {
    urls: { 0: flameTrooper0, 1: flameTrooper1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 95,
    origin: { x: 0.5, y: 0.705 },
    height: 44,
    // A three-quarter view shows the fuel tanks beside the figure.
    portraitDirection: 2,
    muzzles: [
      [0.948, 0.478],
      [0.895, 0.59],
      [0.781, 0.68],
      [0.625, 0.734],
      [0.45, 0.744],
      [0.282, 0.708],
      [0.147, 0.632],
      [0.067, 0.528],
      [0.052, 0.411],
      [0.105, 0.298],
      [0.219, 0.208],
      [0.375, 0.154],
      [0.55, 0.144],
      [0.718, 0.18],
      [0.853, 0.256],
      [0.933, 0.361],
    ],
  },
  // Baked by the render studio like the other infantry (#253), with a wider
  // view for the rotary gun held at the hip; `muzzles` is where its barrel
  // ends in each direction, so shots start there.
  "machine-gunner": {
    urls: { 0: machineGunner0, 1: machineGunner1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 99,
    origin: { x: 0.5, y: 0.691 },
    height: 46,
    muzzles: [
      [0.947, 0.547],
      [0.892, 0.671],
      [0.776, 0.755],
      [0.63, 0.81],
      [0.456, 0.821],
      [0.293, 0.788],
      [0.144, 0.707],
      [0.065, 0.594],
      [0.063, 0.514],
      [0.108, 0.408],
      [0.206, 0.33],
      [0.349, 0.23],
      [0.525, 0.21],
      [0.695, 0.236],
      [0.875, 0.332],
      [0.939, 0.435],
    ],
  },
  artillery: {
    urls: { 0: artillery0, 1: artillery1 },
    frame: 160,
    directional: true,
    standing: false,
    displaySize: 164,
    origin: { x: 0.5, y: 0.587 },
    height: 48,
    silhouette: true,
  },
  bulldozer: {
    urls: { 0: bulldozer0, 1: bulldozer1 },
    frame: 144,
    directional: true,
    standing: false,
    displaySize: 138,
    origin: { x: 0.5, y: 0.588 },
    height: 40,
    silhouette: true,
  },
  "pontoon-bridgelayer": {
    urls: { 0: pontoonBridgelayer0, 1: pontoonBridgelayer1 },
    frame: 144,
    directional: true,
    standing: false,
    displaySize: 146,
    origin: { x: 0.5, y: 0.5886 },
    height: 42,
    silhouette: true,
  },
  // The Attack Helicopter (#328). The game lifts it to its flying height and
  // draws its main rotor and shadow (rendering/helicopter.ts).
  aircraft: {
    urls: { 0: helicopter0, 1: helicopter1 },
    frame: 144,
    directional: true,
    standing: false,
    displaySize: 146,
    origin: { x: 0.5, y: 0.569 },
    height: 30,
    silhouette: true,
  },
  // The UAV (#589), drawn high above its ground shadow like every flyer.
  uav: {
    urls: { 0: uav0, 1: uav1 },
    frame: 96,
    directional: true,
    standing: false,
    displaySize: 76,
    origin: { x: 0.5, y: 0.552 },
    height: 18,
    silhouette: true,
  },
  medic: {
    urls: { 0: medic0, 1: medic1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 86,
    origin: { x: 0.5, y: 0.733 },
    height: 44,
  },
  "rpg-soldier": {
    urls: { 0: rpgSoldier0, 1: rpgSoldier1 },
    frame: 96,
    directional: true,
    standing: true,
    displaySize: 92,
    origin: { x: 0.5, y: 0.718 },
    height: 45,
  },
  harvester: {
    urls: { 0: harvester0, 1: harvester1 },
    frame: 144,
    directional: true,
    standing: false,
    displaySize: 132,
    origin: { x: 0.5, y: 0.588 },
    height: 38,
    silhouette: true,
  },
  // A ship is drawn from 16 headings and sits on the water at its position.
  gunboat: {
    urls: { 0: gunboat0, 1: gunboat1 },
    frame: 144,
    directional: true,
    standing: false,
    displaySize: 144,
    origin: { x: 0.5, y: 0.58 },
    height: 38,
    silhouette: true,
  },
  "jet-ski": {
    urls: { 0: jetSki0, 1: jetSki1 },
    frame: 112,
    directional: true,
    standing: false,
    displaySize: 112,
    origin: { x: 0.5, y: 0.6101 },
    height: 39,
    silhouette: true,
  },
  warship: {
    urls: { 0: warship0, 1: warship1 },
    frame: 192,
    directional: true,
    standing: false,
    displaySize: 192,
    origin: { x: 0.5, y: 0.5882 },
    height: 61,
    silhouette: true,
  },
  port: {
    urls: { 0: port0, 1: port1 },
    frame: 288,
    directional: false,
    standing: false,
    displaySize: 196,
    origin: { x: 0.5, y: 0.628 },
    height: 86,
    silhouette: true,
  },
  turret: {
    urls: { 0: turret0, 1: turret1 },
    frame: 112,
    directional: true,
    standing: false,
    displaySize: 96,
    origin: { x: 0.5, y: 0.591 },
    height: 44,
    silhouette: true,
  },
  "sniper-tower": {
    urls: { 0: sniperTower0, 1: sniperTower1 },
    frame: 192,
    directional: false,
    standing: false,
    displaySize: 138,
    origin: { x: 0.5, y: 0.714 },
    height: 82,
    silhouette: true,
  },
  "tunnel-entrance": {
    urls: { 0: tunnelEntrance0, 1: tunnelEntrance1 },
    frame: 160,
    directional: false,
    standing: false,
    displaySize: 126,
    origin: { x: 0.5, y: 0.617 },
    height: 52,
    silhouette: true,
  },
  "iron-dome": {
    urls: { 0: ironDome0, 1: ironDome1 },
    frame: 160,
    directional: false,
    standing: false,
    displaySize: 124,
    origin: { x: 0.5, y: 0.614 },
    height: 56,
    silhouette: true,
  },
  // The Observation Tower (#351): a watchtower baked from a model in code.
  "observation-tower": {
    urls: { 0: observationTower0, 1: observationTower1 },
    frame: 160,
    directional: false,
    standing: false,
    displaySize: 112,
    origin: { x: 0.5, y: 0.681 },
    height: 70,
    silhouette: true,
  },
  // The Crystal Extractor (#350): a drilling rig baked from a model in code.
  "crystal-extractor": {
    urls: { 0: crystalExtractor0, 1: crystalExtractor1 },
    frame: 128,
    directional: false,
    standing: false,
    displaySize: 80,
    origin: { x: 0.5, y: 0.6 },
    height: 30,
    silhouette: true,
  },
  refinery: {
    urls: { 0: refinery0, 1: refinery1 },
    frame: 160,
    directional: false,
    standing: false,
    displaySize: 124,
    origin: { x: 0.5, y: 0.606 },
    height: 52,
    silhouette: true,
  },
  "heavy-harvester": {
    urls: { 0: heavyHarvester0, 1: heavyHarvester1 },
    frame: 160,
    directional: true,
    standing: false,
    displaySize: 158,
    origin: { x: 0.5, y: 0.587 },
    height: 46,
    silhouette: true,
  },
  // A 3×3 hangar (#747); frame 0 is empty, frame 1 repairing (door down).
  "repair-depot": {
    urls: { 0: repairDepot0, 1: repairDepot1 },
    frame: 352,
    directional: false,
    standing: false,
    displaySize: 210,
    origin: { x: 0.5, y: 0.6218 },
    height: 90,
    silhouette: true,
  },
  headquarters: {
    urls: { 0: headquarters0, 1: headquarters1 },
    frame: 368,
    directional: false,
    standing: false,
    displaySize: 218,
    origin: { x: 0.5, y: 0.642 },
    height: 94,
    silhouette: true,
  },
};

export function entitySheet(kind: EntityKind): EntitySheet | undefined {
  return SHEETS[kind];
}

export const UPGRADED_SHEETS: Partial<
  Record<EntityKind, Record<PlayerId, string>>
> = {
  soldier: { 0: soldierUpgraded0, 1: soldierUpgraded1 },
  "shielded-sentinel": {
    0: shieldedSentinelUpgraded0,
    1: shieldedSentinelUpgraded1,
  },
};

export const sheetTexture = (
  kind: EntityKind,
  owner: PlayerId,
  upgraded = false,
): string =>
  upgraded && UPGRADED_SHEETS[kind]
    ? `${kind}-3d-upgraded-${owner}`
    : `${kind}-3d-${owner}`;

/** Frame of an entity's sheet that shows it facing a simulation angle. */
export function sheetFrame(kind: EntityKind, facing: number): number {
  return SHEETS[kind]?.directional ? directionFrame(facing) : 0;
}

/**
 * Screen offset at zoom 1 from an entity's position to the muzzle drawn in the
 * frame that faces `angle`; null when its sheet records no muzzle.
 */
export function sheetMuzzle(
  kind: EntityKind,
  angle: number,
): { x: number; y: number } | null {
  const sheet = SHEETS[kind];
  const tip = sheet?.muzzles?.[directionFrame(angle)];
  if (!sheet || !tip) return null;
  return {
    x: (tip[0] - sheet.origin.x) * sheet.displaySize,
    y: (tip[1] - sheet.origin.y) * sheet.displaySize,
  };
}

export const ROCK_SHEET = {
  texture: "moss-rocks",
  frame: 256,
  origin: { x: 0.5, y: 0.619 },
  frames: [0, 1, 2, 3, 4, 5],
} as const;

export const GRANITE_SHEET = {
  texture: "granite-rocks",
  frame: 256,
  origin: { x: 0.5, y: 0.554 },
  frames: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  hero: [0, 1, 2, 3],
  medium: [4, 5, 6, 7],
  boulder: [8, 9, 10, 11],
} as const;

export const PINE_SHEET = {
  texture: "verdant-pines",
  frame: 256,
  origin: { x: 0.5, y: 0.714 },
  trees: [0, 1, 2, 3, 4, 5],
  scrubs: [6, 7],
} as const;

export const CRYSTAL_SHEET = {
  texture: "pbr-crystals",
  frame: 160,
  displaySize: 108,
  origin: { x: 0.5, y: 0.635 },
  active: [0, 1, 2, 3],
  depletedOffset: 4,
} as const;

/**
 * The original terrain sheet supplies crystals. `frames` lists each group, and
 * `origin` is the middle of an object's base inside a frame. Each crystal
 * frame has an exhausted version `depletedOffset` frames later, drawn when its
 * deposit is empty. It is a separate baked image rather than a runtime tint,
 * so the exhausted look comes from the same reproducible bake as the rest.
 */
export const TERRAIN_SHEET = {
  texture: "terrain-3d",
  frame: 96,
  displaySize: 84,
  origin: { x: 0.5, y: 0.619 },
  frames: {
    rocks: [0, 1, 2, 3],
    largeCrystals: [4, 5],
    smallCrystals: [6, 7],
  },
  depletedOffset: 4,
} as const;

/**
 * The strike drone (#159), baked from a model built in code
 * (tools/sprite-baker/procedural.js). Not an entity: drawn while in flight.
 */
export const DRONE_SHEET = {
  urls: { 0: strikeDrone0, 1: strikeDrone1 } as Record<PlayerId, string>,
  texture: (owner: PlayerId) => `drone-3d-${owner}`,
  frame: 96,
  displaySize: 86,
  origin: { x: 0.5, y: 0.599 },
} as const;

/**
 * Dedicated 128x128 24° 3/4 hero-angle PBR portraits for all units and
 * buildings (exact PR #444 PORTRAIT_KINDS order + tunnel-entrance).
 * Rebaked atlases: portraits-0/1.png (Render Studio bake-portraits).
 */
export const PORTRAIT_KINDS: readonly EntityKind[] = [
  "headquarters",
  "soldier",
  "artillery",
  "tank",
  "anti-tank-drone",
  "shielded-sentinel",
  "aircraft",
  "harvester",
  "heavy-harvester",
  "turret",
  "sniper-tower",
  "medic",
  "bulldozer",
  "rpg-soldier",
  "grenadier",
  "flame-trooper",
  "cryo-trooper",
  "port",
  "gunboat",
  "tunnel-entrance",
  "iron-dome",
  "refinery",
  "machine-gunner",
  "scout",
  "attack-dog",
  "flak-truck",
  "uav",
  "troop-transport",
  "wall",
  "storm-beacon",
  "observation-tower",
  "crystal-extractor",
  "engineer",
  "attack-jeep",
  "jet-ski",
  "warship",
  "thief",
  "pontoon-bridgelayer",
  "repair-depot",
];

export const PORTRAIT_SHEET = {
  urls: { 0: portraits0, 1: portraits1 } as Record<PlayerId, string>,
  texture: (owner: PlayerId) => `portraits-3d-${owner}`,
  frame: 128,
} as const;

export const UPGRADED_PORTRAIT_KINDS: readonly EntityKind[] = [
  "soldier",
  "shielded-sentinel",
];

export const UPGRADED_PORTRAIT_SHEET = {
  urls: { 0: portraitsUpgraded0, 1: portraitsUpgraded1 } as Record<
    PlayerId,
    string
  >,
  texture: (owner: PlayerId) => `portraits-3d-upgraded-${owner}`,
  frame: 128,
} as const;

/** The recon quadcopter (#370): 16 headings per team, like the strike drone. */
export const RECON_SHEET = {
  urls: { 0: recon0, 1: recon1 } as Record<PlayerId, string>,
  texture: (owner: PlayerId) => `recon-3d-${owner}`,
  frame: 72,
  displaySize: 78,
  origin: { x: 0.5, y: 0.569 },
} as const;

export function preloadSheets(scene: Phaser.Scene): void {
  for (const owner of [0, 1] as const) {
    scene.load.spritesheet(
      RECON_SHEET.texture(owner),
      RECON_SHEET.urls[owner],
      { frameWidth: RECON_SHEET.frame, frameHeight: RECON_SHEET.frame },
    );
    scene.load.spritesheet(
      DRONE_SHEET.texture(owner),
      DRONE_SHEET.urls[owner],
      {
        frameWidth: DRONE_SHEET.frame,
        frameHeight: DRONE_SHEET.frame,
      },
    );
    scene.load.spritesheet(
      PORTRAIT_SHEET.texture(owner),
      PORTRAIT_SHEET.urls[owner],
      {
        frameWidth: PORTRAIT_SHEET.frame,
        frameHeight: PORTRAIT_SHEET.frame,
      },
    );
    scene.load.spritesheet(
      UPGRADED_PORTRAIT_SHEET.texture(owner),
      UPGRADED_PORTRAIT_SHEET.urls[owner],
      {
        frameWidth: UPGRADED_PORTRAIT_SHEET.frame,
        frameHeight: UPGRADED_PORTRAIT_SHEET.frame,
      },
    );
  }
  for (const [kind, sheet] of Object.entries(SHEETS))
    for (const owner of [0, 1] as const) {
      scene.load.spritesheet(
        sheetTexture(kind as EntityKind, owner),
        sheet.urls[owner],
        { frameWidth: sheet.frame, frameHeight: sheet.frame },
      );
      const upgradedUrls = UPGRADED_SHEETS[kind as EntityKind];
      if (upgradedUrls) {
        scene.load.spritesheet(
          sheetTexture(kind as EntityKind, owner, true),
          upgradedUrls[owner],
          { frameWidth: sheet.frame, frameHeight: sheet.frame },
        );
      }
    }
  scene.load.spritesheet(ROCK_SHEET.texture, mossRocks, {
    frameWidth: ROCK_SHEET.frame,
    frameHeight: ROCK_SHEET.frame,
  });
  scene.load.spritesheet(GRANITE_SHEET.texture, graniteRocks, {
    frameWidth: GRANITE_SHEET.frame,
    frameHeight: GRANITE_SHEET.frame,
  });
  scene.load.spritesheet(PINE_SHEET.texture, pines, {
    frameWidth: PINE_SHEET.frame,
    frameHeight: PINE_SHEET.frame,
  });
  scene.load.spritesheet(CRYSTAL_SHEET.texture, crystals, {
    frameWidth: CRYSTAL_SHEET.frame,
    frameHeight: CRYSTAL_SHEET.frame,
  });
  scene.load.spritesheet(TERRAIN_SHEET.texture, terrain, {
    frameWidth: TERRAIN_SHEET.frame,
    frameHeight: TERRAIN_SHEET.frame,
  });
}

/** Share of a figure's height, from the feet up, that counts as its body. */
const BODY_SHARE = 0.7;

/**
 * Distance in simulation units from a clicked point to an entity. A standing
 * figure's position is at its feet and its body rises above them on screen, so
 * it is measured to the line from its feet to its chest. A click on the body
 * is then closer to that figure than to the feet of one standing behind it.
 */
export function clickDistance(
  entity: Point & { kind: EntityKind },
  point: Point,
): number {
  // A flyer's body is drawn above its position: measure to the body.
  const lift = altitudeOf(entity.kind) / WORLD_TO_SCREEN;
  if (lift > 0)
    return Math.hypot(point.x - entity.x, point.y - (entity.y - lift));
  const sheet = SHEETS[entity.kind];
  const body = sheet?.standing
    ? (sheet.height * BODY_SHARE) / WORLD_TO_SCREEN
    : 0;
  const above = Math.max(0, Math.min(body, entity.y - point.y));
  return Math.hypot(point.x - entity.x, point.y - (entity.y - above));
}

/**
 * Test the pixels of the image as it was last drawn, including its facing,
 * in-between position, altitude and bank. The pointer is in simulation units.
 */
export function onSilhouette(
  kind: EntityKind,
  sprite: Phaser.GameObjects.Image | undefined,
  point: Point,
): boolean {
  if (!sprite || !SHEETS[kind]?.silhouette) return false;
  const local = sprite
    .getWorldTransformMatrix()
    .applyInverse(point.x * WORLD_TO_SCREEN, point.y * WORLD_TO_SCREEN);
  const x = Math.floor(local.x + sprite.displayOriginX),
    y = Math.floor(local.y + sprite.displayOriginY);
  if (x < 0 || y < 0 || x >= sprite.width || y >= sprite.height) return false;
  const alpha = sprite.scene.textures.getPixelAlpha(
    x,
    y,
    sprite.texture.key,
    sprite.frame.name,
  );
  return (alpha ?? 0) > 128;
}

/** A rectangle of a source image to show as a portrait. */
export interface PortraitRegion {
  image: HTMLImageElement | HTMLCanvasElement;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Dedicated 128x128 hero-angle portrait frame for `kind` if loaded; falls back
 * to frame 4 of the unit's battlefield sheet (exact PR #444 contract).
 */
export function portraitFrame(
  scene: Phaser.Scene,
  kind: EntityKind,
  owner: PlayerId,
  upgraded = false,
): PortraitRegion | undefined {
  if (upgraded) {
    const upIndex = UPGRADED_PORTRAIT_KINDS.indexOf(kind);
    const upKey = UPGRADED_PORTRAIT_SHEET.texture(owner);
    if (upIndex >= 0 && scene.textures?.exists(upKey)) {
      const image = scene.textures
        .get(upKey)
        .getSourceImage() as HTMLImageElement;
      const size = UPGRADED_PORTRAIT_SHEET.frame;
      return {
        image,
        x: upIndex * size,
        y: 0,
        width: size,
        height: size,
      };
    }
  }
  const index = PORTRAIT_KINDS.indexOf(kind);
  const portraitKey = PORTRAIT_SHEET.texture(owner);
  if (index >= 0 && scene.textures?.exists(portraitKey)) {
    const image = scene.textures
      .get(portraitKey)
      .getSourceImage() as HTMLImageElement;
    const size = PORTRAIT_SHEET.frame;
    return {
      image,
      x: index * size,
      y: 0,
      width: size,
      height: size,
    };
  }
  const sheet = SHEETS[kind],
    key = sheetTexture(kind, owner);
  if (!sheet || !scene.textures?.exists(key)) return undefined;
  const image = scene.textures.get(key).getSourceImage() as HTMLImageElement;
  const size = sheet.frame;
  return {
    image,
    x: (sheet.directional ? (sheet.portraitDirection ?? 4) : 0) * size,
    y: 0,
    width: size,
    height: size,
  };
}
