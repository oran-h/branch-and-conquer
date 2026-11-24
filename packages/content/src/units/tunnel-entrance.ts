import type { UnitDefinition } from "@bac/shared";
import { TUNNEL_BUILD_TICKS_PER_TILE } from "../tunnels";

/** Pair pricing belongs to the tunnel quote, never this individual entrance. */
export const tunnelEntranceDefinition: UnitDefinition = {
  name: "Tunnel entrance",
  description: "Shared passage for Sentinels and Medics",
  category: "building",
  behavior: "stationary",
  health: 350,
  cost: 0,
  buildTicks: TUNNEL_BUILD_TICKS_PER_TILE,
  speed: 0,
  radius: 400,
  damage: 0,
  range: 0,
  vision: 4000,
  cooldown: 0,
  shield: 0,
  armor: "structure",
  weapon: null,
};
