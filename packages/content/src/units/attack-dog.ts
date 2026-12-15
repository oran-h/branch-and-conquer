import type { UnitDefinition } from "@bac/shared";

// A cheap, fast, fragile dog (#423). Its bite does little damage, but it
// pins enemy infantry in place for a short, fixed time while they keep
// firing, so its owner gets a window to focus them down or slip past. Values
// are starting points tuned in play.
export const attackDogDefinition: UnitDefinition = {
  name: "Attack Dog",
  description: "Fast; its bite pins enemy infantry",
  category: "unit",
  behavior: "combat",
  health: 50,
  cost: 60,
  buildTicks: 60,
  movement: { speed: 140 },
  radius: 185,
  // A bite: it has to close right in.
  weapon: { class: "rifle", damage: 5, range: 250, cooldown: 100 },
  // The rifle damage class models a bite, not a drone-intercepting gun.
  interceptsDrones: false,
  vision: 4500,
  shield: 0,
  armor: "light",
  targets: ["ground"],
  // 3 s pinned, then 8 s before any dog can pin that soldier again.
  pin: { ticks: 60, immunityTicks: 160 },
};
