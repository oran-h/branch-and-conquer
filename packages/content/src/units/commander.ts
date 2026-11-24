import type { UnitDefinition } from "@bac/shared";

/**
 * A single field leader per side: a capable fighter on its own, but its
 * value is Rally Cry, which speeds up the reload of every friendly troop
 * around it for a few seconds. Losing it costs a lot and is visible.
 */
export const commanderDefinition: UnitDefinition = {
  name: "Field Commander",
  description: "One per side; Rally Cry speeds up nearby troops' fire",
  category: "unit",
  behavior: "combat",
  health: 420,
  cost: 600,
  buildTicks: 300,
  speed: 80,
  radius: 200,
  damage: 20,
  range: 3500,
  cooldown: 18,
  shield: 0,
  armor: "light",
  weapon: "rifle",
  // A rifle, like every infantry weapon: it cannot reach a flyer (#131).
  targets: ["ground"],
  // A leader sees a little farther than its 3.5-tile rifle reaches.
  vision: 5500,
};
