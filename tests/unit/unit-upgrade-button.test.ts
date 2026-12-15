import { describe, expect, it, vi } from "vitest";
import type { Entity, GameState } from "../../packages/shared/src/index";
import {
  createGame,
  spawnEntity,
  step,
  submitCommand,
} from "../../packages/simulation/src/index";
import { tileCenter } from "../../packages/content/src/index";
import { unitUpgradeButtonView } from "../../apps/web/src/ui/unit-upgrade-button";
import { upgradeLook } from "../../apps/web/src/rendering/upgrade-look";

vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../apps/web/src/game/session", () => ({
  view: { started: true, paused: false },
  issue: vi.fn(),
}));

function game(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

function tank(state: GameState, owner: 0 | 1, y: number): Entity {
  return spawnEntity(state, "tank", owner, tileCenter(10, y));
}

function buy(state: GameState, ids: number[]) {
  return submitCommand(state, {
    type: "upgrade-unit",
    tick: state.tick,
    playerId: 0,
    upgrade: "tank-cannon",
    entityIds: ids,
  });
}

describe("unit upgrade button view", () => {
  it("is hidden unless the selection holds an own unit of its kind", () => {
    const state = game();
    const mine = tank(state, 0, 10);
    const enemy = tank(state, 1, 12);
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(10, 14));
    expect(
      unitUpgradeButtonView(state, "tank-cannon", [mine], true).hidden,
    ).toBe(false);
    for (const selection of [[], [enemy], [soldier]])
      expect(
        unitUpgradeButtonView(state, "tank-cannon", selection, true).hidden,
      ).toBe(true);
    expect(
      unitUpgradeButtonView(state, "siege-shells", [mine], true).hidden,
    ).toBe(true);
  });

  it("prices the units that can still be upgraded and names the bonus", () => {
    const state = game();
    const a = tank(state, 0, 10);
    const b = tank(state, 0, 12);
    const one = unitUpgradeButtonView(state, "tank-cannon", [a], true);
    expect(one).toMatchObject({
      hidden: false,
      disabled: false,
      label: "Tank Cannon +15",
      cost: "◆ 100",
      note: "",
      ids: [a.id],
    });
    expect(one.title).toBe(
      "A heavier cannon: each shot deals more damage (60 → 75 damage per shot). Installs in 10 s while the unit keeps fighting. Bought per unit; no refund.",
    );
    const two = unitUpgradeButtonView(state, "tank-cannon", [a, b], true);
    expect(two).toMatchObject({
      label: "Tank Cannon +15 ×2",
      cost: "◆ 200",
      ids: [a.id, b.id],
    });
  });

  it("disables with the credit reason when the whole order is unaffordable", () => {
    const state = game();
    const a = tank(state, 0, 10);
    const b = tank(state, 0, 12);
    state.players[0].credits = 150;
    const view = unitUpgradeButtonView(state, "tank-cannon", [a, b], true);
    expect(view).toMatchObject({
      disabled: true,
      note: "Not enough credits.",
      title: "Not enough credits.",
    });
  });

  it("shows the install countdown, then Installed, and never lets a bought unit be bought again", () => {
    const state = game();
    const a = tank(state, 0, 10);
    expect(buy(state, [a.id]).ok).toBe(true);
    step(state);
    const installing = unitUpgradeButtonView(state, "tank-cannon", [a], true);
    expect(installing).toMatchObject({
      disabled: true,
      cost: null,
      ids: [],
      note: "Installing · 10 s",
    });
    for (let i = 0; i < 200; i++) step(state);
    expect(
      unitUpgradeButtonView(state, "tank-cannon", [a], true),
    ).toMatchObject({ disabled: true, note: "Installed" });
  });

  it("says Ordered, not a countdown, while the order is still queued", () => {
    const state = game();
    const a = tank(state, 0, 10);
    expect(buy(state, [a.id]).ok).toBe(true);
    expect(
      unitUpgradeButtonView(state, "tank-cannon", [a], true),
    ).toMatchObject({
      disabled: true,
      cost: null,
      ids: [],
      note: "Ordered",
      title: "Tank Cannon is already ordered.",
    });
  });

  it("only upgrades the unbought part of a mixed selection", () => {
    const state = game();
    const done = tank(state, 0, 10);
    const fresh = tank(state, 0, 12);
    buy(state, [done.id]);
    step(state);
    const view = unitUpgradeButtonView(
      state,
      "tank-cannon",
      [done, fresh],
      true,
    );
    expect(view).toMatchObject({
      disabled: false,
      cost: "◆ 100",
      ids: [fresh.id],
      label: "Tank Cannon +15 ×1",
    });
  });

  it("is disabled while paused, before the match starts and after it ends", () => {
    const state = game();
    const a = tank(state, 0, 10);
    const paused = unitUpgradeButtonView(state, "tank-cannon", [a], false);
    expect(paused.disabled).toBe(true);
    expect(paused.title).toBe("Resume the match to upgrade.");
    state.outcome = "blue";
    expect(unitUpgradeButtonView(state, "tank-cannon", [a], true).title).toBe(
      "The match is over.",
    );
  });
});

describe("upgrade look", () => {
  it("is none, then installing with rising progress, then upgraded", () => {
    const state = game();
    const a = tank(state, 0, 10);
    expect(upgradeLook(state, a)).toEqual({ phase: "none", progress: 0 });
    buy(state, [a.id]);
    step(state);
    // The order ran on the tick before this one, so one of 200 ticks is gone.
    const first = upgradeLook(state, a);
    expect(first.phase).toBe("installing");
    expect(first.progress).toBeCloseTo(1 / 200, 6);
    for (let i = 0; i < 99; i++) step(state);
    const middle = upgradeLook(state, a);
    expect(middle.phase).toBe("installing");
    expect(middle.progress).toBeCloseTo(0.5, 6);
    for (let i = 0; i < 100; i++) step(state);
    expect(upgradeLook(state, a)).toEqual({ phase: "upgraded", progress: 1 });
  });

  it("ignores kinds that have no upgrade and other units' upgrades", () => {
    const state = game();
    const soldier = spawnEntity(state, "soldier", 0, tileCenter(10, 12));
    soldier.upgradeReadyTick = 5;
    expect(upgradeLook(state, soldier).phase).toBe("none");
    const other = tank(state, 0, 14);
    expect(upgradeLook(state, other).phase).toBe("none");
  });
});
