/** Trial values for #632; protection comes entirely from this destructible shell. */
export const GARRISON = { capacity: 3, health: 600, halfTiles: 1 } as const;

/** Half-turn pair beside the north/east and south/west Verdant crossings. */
export const GARRISON_SITES = [
  { tileX: 30, tileY: 7 },
  { tileX: 41, tileY: 40 },
] as const;
