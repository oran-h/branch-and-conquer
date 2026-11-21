import type { BattlefieldId } from "@bac/shared";
import { createCopperSpring } from "./copper-spring";
import { createBattlefield } from "./verdant-divide";

export const DEFAULT_BATTLEFIELD: BattlefieldId = "verdant-divide";

export const BATTLEFIELDS = {
  "verdant-divide": {
    name: "Verdant Divide",
    create: createBattlefield,
    headquarters: [
      [8, 37],
      [63, 10],
    ],
    rally: [
      [12, 36],
      [59, 11],
    ],
  },
  "copper-spring": {
    name: "Copper Spring",
    create: createCopperSpring,
    headquarters: [
      [5, 13],
      [34, 14],
    ],
    rally: [
      [9, 12],
      [30, 15],
    ],
  },
} as const;
