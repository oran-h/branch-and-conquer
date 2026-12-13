import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../../apps/web/src/diagnostics", () => ({ recordCommand: vi.fn() }));
vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));

import { createGame } from "../../packages/simulation/src";
import { view } from "../../apps/web/src/game/session";
import {
  exitPanMode,
  panModeActive,
  togglePanMode,
} from "../../apps/web/src/input/pan-mode";
import { toggleAttackMove } from "../../apps/web/src/input/attack-move";
import {
  enterTargeting,
  registerTargeting,
} from "../../apps/web/src/input/targeting";

describe("Pan mode (#679)", () => {
  beforeEach(() => {
    exitPanMode();
    view.state = createGame(7);
    view.selected = [];
    view.attackMode = false;
  });

  it("toggles on and off", () => {
    expect(panModeActive()).toBe(false);
    expect(togglePanMode()).toBe(true);
    expect(panModeActive()).toBe(true);
    expect(togglePanMode()).toBe(false);
    expect(panModeActive()).toBe(false);
  });

  it("cancels other targeting modes when it starts", () => {
    const cancel = vi.fn();
    registerTargeting("pan-test", cancel, () => true);
    toggleAttackMove();
    expect(view.attackMode).toBe(true);
    togglePanMode();
    expect(view.attackMode).toBe(false);
    expect(cancel).toHaveBeenCalled();
  });

  it("turns off when another targeting mode starts", () => {
    togglePanMode();
    toggleAttackMove();
    expect(view.attackMode).toBe(true);
    expect(panModeActive()).toBe(false);
    togglePanMode();
    enterTargeting("placement");
    expect(panModeActive()).toBe(false);
  });
});
