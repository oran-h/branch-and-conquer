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
import { crystalExtractorDefinition } from "./crystal-extractor";
import { medicDefinition } from "./medic";
import { stormBeaconDefinition } from "./storm-beacon";
import { machineGunnerDefinition } from "./machine-gunner";
import { tunnelEntranceDefinition } from "./tunnel-entrance";
import { bulldozerDefinition } from "./bulldozer";
import { antiTankDroneDefinition } from "./anti-tank-drone";
import { ironDomeDefinition } from "./iron-dome";
import { uavDefinition } from "./uav";
import { troopTransportDefinition } from "./troop-transport";
import { rpgSoldierDefinition } from "./rpg-soldier";
import { grenadierDefinition } from "./grenadier";
import { flakTruckDefinition } from "./flak-truck";
import { portDefinition } from "./port";
import { reinforcementOutpostDefinition } from "./reinforcement-outpost";
import { gunboatDefinition } from "./gunboat";
export const DEFINITIONS: Record<EntityKind, UnitDefinition> = {
  headquarters: headquartersDefinition,
  soldier: soldierDefinition,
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
  refinery: refineryDefinition,
  "tunnel-entrance": tunnelEntranceDefinition,
  bulldozer: bulldozerDefinition,
  "rpg-soldier": rpgSoldierDefinition,
  grenadier: grenadierDefinition,
  "flak-truck": flakTruckDefinition,
  port: portDefinition,
  "reinforcement-outpost": reinforcementOutpostDefinition,
  gunboat: gunboatDefinition,
  "crystal-extractor": crystalExtractorDefinition,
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
  return def.damage > 0 || def.behavior === "intercept";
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
