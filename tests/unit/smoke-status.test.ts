import { expect, test } from "vitest";
import { SMOKE_SCREEN_COOLDOWN_TICKS } from "../../packages/content/src/index";
import { TICKS_PER_SECOND } from "../../packages/shared/src/index";
import { createGame } from "../../packages/simulation/src/index";
import { smokeStatus } from "../../apps/web/src/ui/smoke-status";

test("the Smoke Screen tile shows its recharge time, then Cover (#630)", () => {
  const state = createGame();
  expect(smokeStatus(state, 0)).toBe("Cover");
  state.smokeScreens.push({ owner: 0, tileX: 10, tileY: 10, startTick: 0 });
  expect(smokeStatus(state, 0)).toBe("0:45");
  expect(smokeStatus(state, 1)).toBe("Cover");
  state.tick = SMOKE_SCREEN_COOLDOWN_TICKS - TICKS_PER_SECOND;
  expect(smokeStatus(state, 0)).toBe("0:01");
  state.tick = SMOKE_SCREEN_COOLDOWN_TICKS;
  expect(smokeStatus(state, 0)).toBe("Cover");
});
