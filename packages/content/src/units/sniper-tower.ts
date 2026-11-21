import type { UnitDefinition } from "@bac/shared";
export const sniperTowerDefinition: UnitDefinition = {
  name: "Sniper Tower",
  description: "Long-range defense with slow, heavy shots",
  category: "building",
  behavior: "defense",
  // The Turret's opposite: it outranges everything and two shots kill a
  // Sentinel, but a 4 s reload means a lone attacker dies on the approach
  // while a group that closes in during the reload destroys it. It costs a
  // little more than a Turret and still loses to 3 Sentinels: its value is
  // the ground it covers. See sniper-tower.test.ts.
  health: 300,
  cost: 300,
  buildTicks: 300,
  speed: 0,
  radius: 450,
  damage: 60,
  range: 7000,
  cooldown: 80,
  vision: 8500,
  shield: 0,
  // Slow, heavy shots cannot track a fast flyer, so air units are the
  // counter to this tower.
  targets: ["ground"],
  armor: "structure",
  weapon: "cannon",
};
