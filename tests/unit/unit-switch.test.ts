import { describe, expect, test } from "vitest";
import type { Entity } from "../../packages/shared/src/index";
import { createGame } from "../../packages/simulation/src/index";
import {
  UnitSwitcher,
  eligibleCombatUnits,
  type ViewportBounds,
} from "../../apps/web/src/input/unit-switch";

const ALL_VISIBLE: ViewportBounds = {
  x: -1000,
  y: -1000,
  width: 10000,
  height: 10000,
};

function setupCombatUnits() {
  const state = createGame();
  // Remove existing player combat units so we control exact positions and ids.
  state.entities = state.entities.filter(
    (e) => !(e.owner === 0 && e.kind === "soldier"),
  );
  const template = state.entities.find(
    (e) => e.owner === 1 && e.kind === "soldier",
  )!;
  const makeSoldier = (id: number, x: number, y: number): Entity => ({
    ...template,
    id,
    owner: 0 as const,
    x,
    y,
    tunnel: undefined,
  });
  const a = makeSoldier(901, 100, 100);
  const b = makeSoldier(902, 200, 100);
  const c = makeSoldier(903, 300, 100);
  state.entities.push(c, a, b);
  return { state, a, b, c };
}

describe("single-unit quick-switch (#468)", () => {
  test("cycles deterministically left-to-right and wraps in both directions", () => {
    const { state, a, b, c } = setupCombatUnits();
    const switcher = new UnitSwitcher();

    let selected: number[] = [];
    const r1 = switcher.switchUnit(state, selected, ALL_VISIBLE, "next");
    expect(r1?.entity.id).toBe(a.id);
    expect(r1?.visible).toBe(true);
    selected = [r1!.entity.id];

    const r2 = switcher.switchUnit(state, selected, ALL_VISIBLE, "next");
    expect(r2?.entity.id).toBe(b.id);
    selected = [r2!.entity.id];

    const r3 = switcher.switchUnit(state, selected, ALL_VISIBLE, "next");
    expect(r3?.entity.id).toBe(c.id);
    selected = [r3!.entity.id];

    // Wraps back to the first unit.
    const r4 = switcher.switchUnit(state, selected, ALL_VISIBLE, "next");
    expect(r4?.entity.id).toBe(a.id);
    selected = [r4!.entity.id];

    // Previous wraps back to the last unit.
    const r5 = switcher.switchUnit(state, selected, ALL_VISIBLE, "previous");
    expect(r5?.entity.id).toBe(c.id);
  });

  test("Shift+N strictly undoes an overshoot even if units swap positions mid-fight", () => {
    const { state, a, b, c } = setupCombatUnits();
    const switcher = new UnitSwitcher();

    const r1 = switcher.switchUnit(state, [], ALL_VISIBLE, "next")!;
    expect(r1.entity.id).toBe(a.id);
    const r2 = switcher.switchUnit(state, [r1.entity.id], ALL_VISIBLE, "next")!;
    expect(r2.entity.id).toBe(b.id);
    const r3 = switcher.switchUnit(state, [r2.entity.id], ALL_VISIBLE, "next")!;
    expect(r3.entity.id).toBe(c.id);

    // Move units so their X ordering changes before undoing.
    a.x = 400;
    b.x = 50;
    c.x = 200;

    const back = switcher.switchUnit(
      state,
      [r3.entity.id],
      ALL_VISIBLE,
      "previous",
    )!;
    expect(back.entity.id).toBe(b.id);
  });

  test("excludes harvesters, buildings, enemy units, and tunneled units", () => {
    const { state, a, b, c } = setupCombatUnits();
    // Put unit b underground in a tunnel.
    b.tunnel = {
      tunnelId: 1,
      fromEntranceId: 2,
      toEntranceId: 3,
      progress: 0.5,
    } as unknown as Entity["tunnel"];
    const eligible = eligibleCombatUnits(state)
      .map((u) => u.id)
      .sort();
    expect(eligible).toEqual([a.id, c.id]);
  });

  test("prefers visible combat units and falls back to off-screen units with visible=false", () => {
    const { state, a, b, c } = setupCombatUnits();
    const switcher = new UnitSwitcher();

    // Only unit b (x=200) is inside the viewport.
    const narrowView: ViewportBounds = {
      x: 150,
      y: 50,
      width: 100,
      height: 100,
    };
    const vis = switcher.switchUnit(state, [], narrowView, "next")!;
    expect(vis.entity.id).toBe(b.id);
    expect(vis.visible).toBe(true);

    // Move viewport away so no combat units are visible: falls back to all
    // friendly combat units and flags visible=false so the camera centers.
    switcher.reset();
    const emptyView: ViewportBounds = {
      x: 2000,
      y: 2000,
      width: 100,
      height: 100,
    };
    const offscreen = switcher.switchUnit(state, [], emptyView, "next")!;
    expect(offscreen.entity.id).toBe(a.id);
    expect(offscreen.visible).toBe(false);

    // After the camera recenters on unit a, the viewport changes to show only a.
    // Pressing next advances to b, and Shift+N still strictly undoes back to a
    // even when the camera recenters again onto b's viewport.
    const aroundA: ViewportBounds = { x: 50, y: 50, width: 100, height: 100 };
    const nextAfterRecenter = switcher.switchUnit(
      state,
      [offscreen.entity.id],
      aroundA,
      "next",
    )!;
    expect(nextAfterRecenter.entity.id).toBe(b.id);
    expect(nextAfterRecenter.visible).toBe(false);

    const aroundB: ViewportBounds = { x: 150, y: 50, width: 100, height: 100 };
    const undoAfterRecenter = switcher.switchUnit(
      state,
      [nextAfterRecenter.entity.id],
      aroundB,
      "previous",
    )!;
    expect(undoAfterRecenter.entity.id).toBe(a.id);
    expect(c.id).toBe(903);
  });

  test("continues from the dead unit's position when the currently selected unit dies and selected becomes []", () => {
    // 4 units a, b, c, d: switch to b, kill b, and pass [] as BattlefieldRenderer does.
    for (const [direction, expectedIdx] of [
      ["next", 2], // c
      ["previous", 0], // a
    ] as const) {
      const { state, a, b, c } = setupCombatUnits();
      const d = { ...c, id: 904, x: 400 };
      state.entities.push(d);
      const units = [a, b, c, d];
      const switcher = new UnitSwitcher();

      const r1 = switcher.switchUnit(state, [], ALL_VISIBLE, "next")!;
      expect(r1.entity.id).toBe(a.id);
      const r2 = switcher.switchUnit(
        state,
        [r1.entity.id],
        ALL_VISIBLE,
        "next",
      )!;
      expect(r2.entity.id).toBe(b.id);

      // Kill the currently selected unit b; the renderer empties view.selected to [].
      state.entities = state.entities.filter((e) => e.id !== b.id);
      const afterDeath = switcher.switchUnit(
        state,
        [],
        ALL_VISIBLE,
        direction,
      )!;
      expect(afterDeath.entity.id).toBe(units[expectedIdx]!.id);
    }
  });

  test("skips destroyed units cleanly and returns null when no combat units remain", () => {
    const { state, a, b, c } = setupCombatUnits();
    const switcher = new UnitSwitcher();

    const r1 = switcher.switchUnit(state, [], ALL_VISIBLE, "next")!;
    expect(r1.entity.id).toBe(a.id);

    // Destroy b before pressing next.
    state.entities = state.entities.filter((e) => e.id !== b.id);
    const r2 = switcher.switchUnit(state, [r1.entity.id], ALL_VISIBLE, "next")!;
    expect(r2.entity.id).toBe(c.id);

    // Remove all remaining friendly combat units.
    state.entities = state.entities.filter(
      (e) => e.id !== a.id && e.id !== c.id,
    );
    expect(
      switcher.switchUnit(state, [r2.entity.id], ALL_VISIBLE, "next"),
    ).toBeNull();
  });

  test("reset clears cycle state (e.g. on Escape or match restart)", () => {
    const { state, a, b } = setupCombatUnits();
    const switcher = new UnitSwitcher();

    const r1 = switcher.switchUnit(state, [], ALL_VISIBLE, "next")!;
    expect(r1.entity.id).toBe(a.id);
    const r2 = switcher.switchUnit(state, [r1.entity.id], ALL_VISIBLE, "next")!;
    expect(r2.entity.id).toBe(b.id);

    switcher.reset();
    // After clearing selection and resetting, V starts cleanly from the first unit again.
    const r3 = switcher.switchUnit(state, [], ALL_VISIBLE, "next")!;
    expect(r3.entity.id).toBe(a.id);
  });
});
