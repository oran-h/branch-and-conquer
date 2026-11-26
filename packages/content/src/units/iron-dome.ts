import type { UnitDefinition } from "@bac/shared";

export const ironDomeDefinition: UnitDefinition = {
  name: "Iron Dome",
  description:
    "Anti-air battery: one shot destroys an aircraft, an airstrike bomber, a strike drone or a recon drone",
  category: "building",
  behavior: "defense",
  // First-guess numbers, not tuned balance. The point of this building is
  // that nothing else counters the air as well: its single shot is far above
  // any flyer's health (an Attack Helicopter has 350), so one hit destroys it, and the
  // same shot brings down an airstrike's plane, so it releases no more missiles. The
  // price is that it cannot hurt anything on the ground, so it needs a Turret
  // or Sentinels beside it, and it is a building the enemy can simply attack.
  health: 250,
  cost: 300,
  buildTicks: 280,
  speed: 0,
  radius: 450,
  damage: 400,
  range: 6000,
  cooldown: 30,
  // Range plus 1500, like the Turret and the Sniper Tower: the dome sees every
  // flyer or airstrike plane its weapon can reach (fog of war rule).
  vision: 7500,
  shield: 0,
  // An anti-air battery cannot aim at the ground.
  targets: ["air"],
  // Its battery also reaches the high-flying UAV (#589).
  reachesHighAltitude: true,
  // A concrete battery like the other defenses. One heavy shot, so a cannon:
  // full damage to the light armor of every flyer so far.
  armor: "structure",
  weapon: "cannon",
  // Cannons cannot track a drone, but an anti-air battery is built to: it
  // shoots strike and recon drones down with the same shot and reload (#474).
  interceptsDrones: true,
};
