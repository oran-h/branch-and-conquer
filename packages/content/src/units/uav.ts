import type { UnitDefinition } from "@bac/shared";

export const uavDefinition: UnitDefinition = {
  name: "UAV",
  description: "High-flying observation and strike drone with 15 munitions",
  category: "unit",
  behavior: "combat",
  // #589, first-guess numbers, not tuned balance. It flies above the reach
  // of rifles, Turrets, Sniper Towers and Artillery: only the Attack
  // Helicopter and the Iron Dome can hit it (`highAltitude`). It watches the
  // area it is sent to and fires only at targets its player orders, 15 times,
  // then flies home to rearm.
  health: 200,
  cost: 400,
  buildTicks: 400,
  movement: { speed: 110 },
  weapon: { class: "cannon", damage: 40, range: 4500, cooldown: 40 },
  radius: 250,
  // Sees beyond its strike range, as the fog of war rules require.
  vision: 6000,
  shield: 0,
  armor: "light",
  layer: "air",
  // It strikes the ground only; it has no gun for other flyers.
  targets: ["ground"],
  highAltitude: true,
  // Airstrike missiles fall far below it.
  evadesAirstrikes: true,
  munitions: { load: 15, rearmTicks: 300 },
};
