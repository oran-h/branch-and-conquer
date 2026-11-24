import type { Battlefield, BattlefieldId } from "@bac/shared";
import { ALPINE_HEADQUARTERS, createAlpineSpring } from "./alpine-spring";
import { createTidalReach } from "./tidal-reach";
import { createCopperSpring } from "./copper-spring";
import {
  createRandomBattlefield,
  RANDOM_MAP_HEADQUARTERS,
  RANDOM_MAP_RALLY,
} from "./random-map";
import { createBattlefield } from "./verdant-divide";

export const DEFAULT_BATTLEFIELD: BattlefieldId = "verdant-divide";

export interface BattlefieldEntry {
  readonly name: string;
  readonly create: (seed?: number) => Battlefield;
  readonly headquarters: readonly [
    readonly [number, number],
    readonly [number, number],
  ];
  readonly rally: readonly [
    readonly [number, number],
    readonly [number, number],
  ];
}

export const BATTLEFIELDS: Readonly<Record<BattlefieldId, BattlefieldEntry>> = {
  "tidal-reach": {
    name: "Tidal Reach",
    create: createTidalReach,
    headquarters: [
      [15, 24],
      [56, 23],
    ],
    rally: [
      [17, 24],
      [54, 23],
    ],
  },
  "verdant-divide": {
    name: "Verdant Divide",
    create: () => createBattlefield(),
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
    create: () => createCopperSpring(),
    headquarters: [
      [5, 13],
      [34, 14],
    ],
    rally: [
      [9, 12],
      [30, 15],
    ],
  },
  "alpine-spring": {
    name: "Alpine Spring",
    create: () => createAlpineSpring(),
    headquarters: ALPINE_HEADQUARTERS,
    rally: [
      [10, 20],
      [29, 7],
    ],
  },
  random: {
    name: "Randomly Generated Map",
    create: (seed?: number) => createRandomBattlefield(seed),
    headquarters: RANDOM_MAP_HEADQUARTERS,
    rally: RANDOM_MAP_RALLY,
  },
};

export function isBattlefieldId(value: unknown): value is BattlefieldId {
  return typeof value === "string" && Object.hasOwn(BATTLEFIELDS, value);
}
