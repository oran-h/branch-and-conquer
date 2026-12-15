import { TICKS_PER_SECOND, type GameState, type PlayerId } from "@bac/shared";
import { IRON_CURTAIN_COOLDOWN_TICKS } from "@bac/content";

/**
 * The Iron Curtain tile's short status (#810): "Shield" when one may be
 * cast, otherwise the time left until the side's cooldown ends, as m:ss
 * rounded up, so it never shows 0:00 while still recharging.
 */
export function ironCurtainStatus(
  state: Readonly<GameState>,
  owner: PlayerId,
): string {
  const own = state.ironCurtains.find((c) => c.owner === owner);
  const left = own
    ? own.startTick + IRON_CURTAIN_COOLDOWN_TICKS - state.tick
    : 0;
  if (left <= 0) return "Shield";
  const seconds = Math.ceil(left / TICKS_PER_SECOND);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
