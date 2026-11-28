import type { UnitDefinition } from "@bac/shared";

// Infantry with a rapid-fire machine gun that fires only once it has stood
// still for `setupTicks` (#253). Set up, it outshoots a Sentinel rush: it
// reaches a little farther (3400 vs 3000) and fires five times as often. On the
// move it cannot fire at all, its rifle rounds deal half damage to a Tank's
// heavy armor, and a Tank (3500) outranges it, so flanks and vehicles are its
// answer. Tuned in equal-cost headless fights (see the PR): three set-up
// gunners (450) beat a five-Sentinel rush (450) and lose to a Tank push, to
// Sentinels when advancing, and when caught redeploying. At 120 health a Tank
// shell kills one in two hits instead of three, which keeps the Tank push a
// clear loss for the gunners.
export const machineGunnerDefinition: UnitDefinition = {
  name: "Machine Gunner",
  description: "Rapid fire, but only once set up",
  category: "unit",
  behavior: "combat",
  health: 120,
  cost: 150,
  buildTicks: 120,
  movement: { speed: 70 },
  radius: 185,
  vision: 5000,
  shield: 0,
  setupTicks: 30,
  armor: "light",
  weapon: { class: "rifle", damage: 6, range: 3400, cooldown: 3 },
  targets: ["ground"],
};
