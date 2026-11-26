import { TILE, type UnitDefinition } from "@bac/shared";
export const aircraftDefinition: UnitDefinition = {
  name: "Attack Helicopter",
  description: "Heavy gunship that rockets ground forces",
  category: "unit",
  behavior: "combat",
  // A heavy air unit (#328): expensive and tough, it flies over rocks,
  // buildings and ground units and fires rocket salvos that also hit what
  // stands next to its target. General ground units (infantry and Tanks, #429)
  // cannot reach it, so only Turrets, other helicopters, and dedicated anti-air
  // (Flak Trucks) answer it. It is not affected by mines or airstrikes. (Mines
  // already skip every flyer; the Anti-Tank Drone is still hit by an airstrike,
  // as released, so the airstrike exemption is this explicit flag and not the
  // air layer.) The internal kind stays `aircraft` so commands and snapshots
  // are unchanged.
  // Its range is shorter than a Turret's and a Flak Truck's: an unescorted
  // Harvester or Tank column loses to it, a lone Turret trades for the
  // Harvester, and Flak Truck escort shuts it down (see attack-helicopter.test.ts
  // and anti-air-rebalance.test.ts).
  health: 350,
  cost: 550,
  buildTicks: 400,
  speed: 150,
  radius: 250,
  damage: 50,
  range: 3200,
  cooldown: 30,
  // Sees like a Tank, past its own 3200 range, as the fog of war rules require.
  vision: 5000,
  shield: 0,
  // Rockets are a cannon-class weapon: strong against a Tank's heavy armor,
  // the tank hunter's role.
  armor: "light",
  weapon: "cannon",
  // Rockets: after the direct hit, the 3 nearest other enemies within a tile
  // of the target take half a shot each.
  splash: {
    radius: TILE,
    reach: "centre",
    primary: "excluded",
    percent: 50,
    maxTargets: 3,
  },
  // Shot down, it spins and falls for 1.5 s, then the wreck hits everything
  // under it, friend or foe.
  crash: { ticks: 30, damage: 60, tileRadius: 1 },
  layer: "air",
  // Rockets for the ground; against another flyer it fires its chin gun for
  // 60% of the damage and no splash (#328 phase 2: helicopters fight in the air).
  targets: ["ground", "air"],
  // Its chin gun also reaches the high-flying UAV (#589).
  reachesHighAltitude: true,
  airDamagePercent: 60,
  // An enemy helicopter within sight comes first: it breaks off a raid or an
  // assault to fight it, then carries on (not during a plain move).
  prioritizesAirThreats: true,
  evadesAirstrikes: true,
};
