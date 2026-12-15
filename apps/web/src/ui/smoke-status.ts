import { TICKS_PER_SECOND, type GameState, type PlayerId } from "@bac/shared";
import { SMOKE_SCREEN_COOLDOWN_TICKS } from "@bac/content";

/**
 * The Smoke Screen tile's short status (#630): "Cover" when one may be laid,
 * otherwise the time left until the side's cooldown ends, as m:ss rounded
 * up, so it never shows 0:00 while still recharging.
 */
export function smokeStatus(
  state: Readonly<GameState>,
  owner: PlayerId,
): string {
  const own = state.smokeScreens.find((s) => s.owner === owner);
  const left = own
    ? own.startTick + SMOKE_SCREEN_COOLDOWN_TICKS - state.tick
    : 0;
  if (left <= 0) return "Cover";
  const seconds = Math.ceil(left / TICKS_PER_SECOND);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
