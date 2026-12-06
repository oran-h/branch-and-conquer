import type {
  Domain,
  EntityKind,
  ProducerKind,
  UnitDefinition,
  UnitKind,
} from "@bac/shared";
import { HARVEST_CAPACITY } from "../rules";
import { headquartersDefinition } from "./headquarters";
import { soldierDefinition } from "./soldier";
import { scoutDefinition } from "./scout";
import { artilleryDefinition } from "./artillery";
import { tankDefinition } from "./tank";
import { shieldedSentinelDefinition } from "./shielded-sentinel";
import { aircraftDefinition } from "./aircraft";
import { harvesterDefinition } from "./harvester";
import { heavyHarvesterDefinition } from "./heavy-harvester";
import { turretDefinition } from "./turret";
import { sniperTowerDefinition } from "./sniper-tower";
import { wallDefinition } from "./wall";
import { refineryDefinition } from "./refinery";
import { observationTowerDefinition } from "./observation-tower";
import { repairDepotDefinition } from "./repair-depot";
import { crystalExtractorDefinition } from "./crystal-extractor";
import { medicDefinition } from "./medic";
import { stormBeaconDefinition } from "./storm-beacon";
import { machineGunnerDefinition } from "./machine-gunner";
import { tunnelEntranceDefinition } from "./tunnel-entrance";
import { bulldozerDefinition } from "./bulldozer";
import { pontoonBridgelayerDefinition } from "./pontoon-bridgelayer";
import { antiTankDroneDefinition } from "./anti-tank-drone";
import { ironDomeDefinition } from "./iron-dome";
import { uavDefinition } from "./uav";
import { attackJeepDefinition } from "./attack-jeep";
import { troopTransportDefinition } from "./troop-transport";
import { attackDogDefinition } from "./attack-dog";
import { engineerDefinition } from "./engineer";
import { thiefDefinition } from "./thief";
import { rpgSoldierDefinition } from "./rpg-soldier";
import { cryoTrooperDefinition } from "./cryo-trooper";
import { flameTrooperDefinition } from "./flame-trooper";
import { grenadierDefinition } from "./grenadier";
import { flakTruckDefinition } from "./flak-truck";
import { portDefinition } from "./port";
import { gunboatDefinition } from "./gunboat";
import { jetSkiDefinition } from "./jet-ski";
import { warshipDefinition } from "./warship";
export const DEFINITIONS: Record<EntityKind, UnitDefinition> = {
  headquarters: headquartersDefinition,
  soldier: soldierDefinition,
  scout: scoutDefinition,
  artillery: artilleryDefinition,
  tank: tankDefinition,
  "anti-tank-drone": antiTankDroneDefinition,
  "shielded-sentinel": shieldedSentinelDefinition,
  aircraft: aircraftDefinition,
  harvester: harvesterDefinition,
  "heavy-harvester": heavyHarvesterDefinition,
  turret: turretDefinition,
  "sniper-tower": sniperTowerDefinition,
  wall: wallDefinition,
  medic: medicDefinition,
  "storm-beacon": stormBeaconDefinition,
  "machine-gunner": machineGunnerDefinition,
  "iron-dome": ironDomeDefinition,
  uav: uavDefinition,
  "troop-transport": troopTransportDefinition,
  "attack-jeep": attackJeepDefinition,
  refinery: refineryDefinition,
  "tunnel-entrance": tunnelEntranceDefinition,
  bulldozer: bulldozerDefinition,
  "pontoon-bridgelayer": pontoonBridgelayerDefinition,
  "rpg-soldier": rpgSoldierDefinition,
  grenadier: grenadierDefinition,
  "cryo-trooper": cryoTrooperDefinition,
  "flame-trooper": flameTrooperDefinition,
  "flak-truck": flakTruckDefinition,
  port: portDefinition,
  gunboat: gunboatDefinition,
  "jet-ski": jetSkiDefinition,
  warship: warshipDefinition,
  "attack-dog": attackDogDefinition,
  "observation-tower": observationTowerDefinition,
  "repair-depot": repairDepotDefinition,
  "crystal-extractor": crystalExtractorDefinition,
  engineer: engineerDefinition,
  thief: thiefDefinition,
};

export const UNIT_KINDS = (Object.keys(DEFINITIONS) as EntityKind[]).filter(
  (kind): kind is UnitKind => DEFINITIONS[kind].category === "unit",
);

/** The building that trains a unit of `kind`: the headquarters unless its definition says otherwise. */
export function producerKindOf(kind: EntityKind): ProducerKind {
  return DEFINITIONS[kind].producer ?? "headquarters";
}

/** Where a unit of `kind` moves: on the ground unless its definition says water. */
export function domainOf(kind: EntityKind): Domain {
  return DEFINITIONS[kind].domain ?? "ground";
}

export function canAttack(kind: EntityKind): boolean {
  const def = DEFINITIONS[kind];
  return hasWeapon(kind) || def.behavior === "intercept";
}

/**
 * Whether `kind` is a harvesting unit (the Harvester and the Heavy Harvester).
 * Rules for Harvesters (escort, return cargo, unsticking, alerts) use this,
 * never a kind name, so every harvesting unit shares them.
 */
export function isHarvester(kind: EntityKind): boolean {
  return DEFINITIONS[kind].behavior === "harvest";
}

/** Crystals a harvesting unit of `kind` carries per trip. */
export function cargoCapacity(kind: EntityKind): number {
  return DEFINITIONS[kind].cargoCapacity ?? HARVEST_CAPACITY;
}

export function isUnitKind(value: unknown): value is UnitKind {
  return typeof value === "string" && UNIT_KINDS.includes(value as UnitKind);
}

/** Shared capability checks for orders and their presentation. */
export function canMove(kind: EntityKind): boolean {
  return DEFINITIONS[kind].movement !== undefined;
}

export function hasWeapon(kind: EntityKind): boolean {
  return DEFINITIONS[kind].weapon !== undefined;
}
