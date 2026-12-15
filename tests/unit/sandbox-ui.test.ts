import { describe, expect, it } from "vitest";
import {
  createSandbox,
  isSandboxOpponentSetting,
  sandboxOpponentSetting,
} from "../../packages/simulation/src/index";
import { recordOf } from "../../apps/web/src/records";
import { canSave } from "../../apps/web/src/saved-game";
import { compatibleBattlefields } from "../../apps/web/src/ui/map-catalog";
import { GameSetupState, getModeMeta } from "../../apps/web/src/ui/setup-state";
import { commandShapeOk } from "../../apps/web/src/saved-command-shape";

describe("Sandbox in the browser (#725)", () => {
  it("is offered on every ground battlefield and never on Tidal Reach", () => {
    expect(compatibleBattlefields("sandbox").map((m) => m.id)).toEqual([
      "verdant-divide",
      "copper-spring",
      "alpine-spring",
      "random",
    ]);
    expect(getModeMeta("sandbox").ctaLabel).toBe("Start sandbox");
  });

  it("chooses a Passive opponent by default and lets Normal/Hard set the difficulty", () => {
    const setup = new GameSetupState("normal", 1);
    setup.selectMode("sandbox");
    expect(setup.sandboxOpponent).toBe("passive");
    expect(setup.difficultyApplies()).toBe(true);
    expect(setup.summaryText()).toContain("Opponent Passive");
    setup.setSandboxOpponent("hard");
    expect(setup.difficulty).toBe("hard");
    setup.setSandboxOpponent("off");
    expect(setup.difficulty).toBe("hard");
    expect(setup.difficultyDescription()).toContain("No red base");
  });

  it("shows the state's opponent setting in the panel", () => {
    expect(sandboxOpponentSetting(createSandbox())).toBe("passive");
    expect(sandboxOpponentSetting(createSandbox({ opponent: "off" }))).toBe(
      "off",
    );
    expect(sandboxOpponentSetting(createSandbox({ opponent: "hard" }))).toBe(
      "hard",
    );
  });

  it("is never saved or recorded, even after a headquarters falls", () => {
    const state = createSandbox();
    expect(canSave(state, false)).toBe(false);
    state.outcome = "blue";
    expect(recordOf(state)).toBeUndefined();
  });

  it("checks the shape of a pending Sandbox command", () => {
    const base = { type: "sandbox-settings", playerId: 0, tick: 0 };
    const state = createSandbox();
    expect(commandShapeOk(state, { ...base, opponent: "off" })).toBe(true);
    expect(commandShapeOk(state, { ...base, revealMap: true })).toBe(true);
    expect(commandShapeOk(state, { ...base, revealMap: false })).toBe(false);
    expect(commandShapeOk(state, { ...base, opponent: "brutal" })).toBe(false);
    expect(isSandboxOpponentSetting("passive")).toBe(true);
  });
});
