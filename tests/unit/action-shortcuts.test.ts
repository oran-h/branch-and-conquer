import { describe, expect, test } from "vitest";
import { DEFINITIONS } from "../../packages/content/src/index";
import {
  createGame,
  headquarters,
  spawnEntity,
  validateCommand,
} from "../../packages/simulation/src/index";
import {
  ALERT_SHORTCUT,
  BUILD_SHORTCUTS,
  CAMOUFLAGE_SHORTCUT,
  CLEAR_OBSTACLE_SHORTCUT,
  COMBAT_STIM_SHORTCUT,
  KeyPressGuard,
  PRODUCTION_SHORTCUTS,
  battlefieldShortcut,
  SELECT_ARMY_SHORTCUT,
  SWITCH_UNIT_SHORTCUT,
  buildShortcutDecision,
  isTextEntryTarget,
  productionShortcutDecision,
  selectArmyShortcutAllowed,
  shortcutAction,
  switchUnitShortcutAllowed,
  type ShortcutKeyEvent,
} from "../../apps/web/src/input/action-shortcuts";

/** A minimal key event; `closest` stands in for the DOM ancestor lookup. */
function key(
  code: string,
  options: Partial<Omit<ShortcutKeyEvent, "code">> & {
    insideTextEntry?: boolean;
  } = {},
): ShortcutKeyEvent {
  const { insideTextEntry, ...rest } = options;
  const target = {
    closest: (selector: string) =>
      insideTextEntry && selector.includes("input") ? {} : null,
  } as unknown as EventTarget;
  return {
    code,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target,
    ...rest,
  };
}

function running() {
  const state = createGame();
  const hq = headquarters(state, 0)!;
  return {
    state,
    hq,
    context: {
      state,
      selected: [hq.id] as number[],
      started: true,
      paused: false,
    },
  };
}

describe("shortcut keys", () => {
  test("V camouflages selected Sentinels (#321), with the usual key rules", () => {
    expect(CAMOUFLAGE_SHORTCUT).toBe("V");
    expect(shortcutAction(key("KeyV"))).toEqual({ type: "camouflage" });
    expect(shortcutAction(key("KeyV", { ctrlKey: true }))).toBeNull();
    expect(shortcutAction(key("KeyV", { insideTextEntry: true }))).toBeNull();
    // V is not taken by any other shortcut.
    expect(Object.values(PRODUCTION_SHORTCUTS)).not.toContain("V");
    expect(Object.values(BUILD_SHORTCUTS)).not.toContain("V");
    expect(SELECT_ARMY_SHORTCUT).not.toBe("V");
    expect(SWITCH_UNIT_SHORTCUT).not.toBe("V");
  });

  test("U jumps to the latest alert (#641), with the usual key rules", () => {
    expect(ALERT_SHORTCUT).toBe("U");
    expect(shortcutAction(key("KeyU"))).toEqual({ type: "jump-to-alert" });
    expect(shortcutAction(key("KeyU", { shiftKey: true }))).toEqual({
      type: "jump-to-alert",
    });
    for (const modifier of ["ctrlKey", "metaKey", "altKey"] as const)
      expect(shortcutAction(key("KeyU", { [modifier]: true }))).toBeNull();
    expect(shortcutAction(key("KeyU", { insideTextEntry: true }))).toBeNull();
    // U is not taken by any other shortcut.
    expect(Object.values(PRODUCTION_SHORTCUTS)).not.toContain("U");
    expect(Object.values(BUILD_SHORTCUTS)).not.toContain("U");
    expect([
      SELECT_ARMY_SHORTCUT,
      CAMOUFLAGE_SHORTCUT,
      SWITCH_UNIT_SHORTCUT,
    ]).not.toContain("U");
  });

  test("N / Shift+N remain exclusive to switch-unit through battlefieldShortcut (#468)", () => {
    const { state, hq } = running();
    expect(Object.values(PRODUCTION_SHORTCUTS)).not.toContain("N");
    expect(Object.values(BUILD_SHORTCUTS)).not.toContain("N");
    expect([
      SELECT_ARMY_SHORTCUT,
      CAMOUFLAGE_SHORTCUT,
      COMBAT_STIM_SHORTCUT,
      CLEAR_OBSTACLE_SHORTCUT,
      ALERT_SHORTCUT,
    ]).not.toContain("N");
    for (const selected of [[], [hq.id]]) {
      expect(
        battlefieldShortcut(key("KeyN"), {
          state,
          selected,
          clearingObstacle: false,
        }),
      ).toEqual({ type: "switch-unit", direction: "next" });
      expect(
        battlefieldShortcut(key("KeyN", { shiftKey: true }), {
          state,
          selected,
          clearingObstacle: true,
        }),
      ).toEqual({ type: "switch-unit", direction: "previous" });
    }
  });

  test("production keys and G select army by physical key", () => {
    expect(PRODUCTION_SHORTCUTS.soldier).toBe("R");
    expect(PRODUCTION_SHORTCUTS.tank).toBe("T");
    expect(PRODUCTION_SHORTCUTS.harvester).toBe("C");
    expect(DEFINITIONS.soldier.name).toBe("Sentinel");
    expect(SELECT_ARMY_SHORTCUT).toBe("G");
    expect(SWITCH_UNIT_SHORTCUT).toBe("N");
    expect(shortcutAction(key("KeyR"))).toEqual({
      type: "produce",
      kind: "soldier",
    });
    expect(shortcutAction(key("KeyT"))).toEqual({
      type: "produce",
      kind: "tank",
    });
    expect(shortcutAction(key("KeyC"))).toEqual({
      type: "produce",
      kind: "harvester",
    });
    expect(shortcutAction(key("KeyG"))).toEqual({ type: "select-army" });
    expect(shortcutAction(key("KeyG", { shiftKey: true }))).toEqual({
      type: "select-idle-combat",
    });
    expect(
      shortcutAction(
        key("KeyG", {
          shiftKey: true,
          insideTextEntry: true,
        }),
      ),
    ).toBeNull();
    expect(
      shortcutAction(key("KeyG", { shiftKey: true, ctrlKey: true })),
    ).toBeNull();
    expect(shortcutAction(key("KeyN"))).toEqual({
      type: "switch-unit",
      direction: "next",
    });
    expect(shortcutAction(key("KeyN", { shiftKey: true }))).toEqual({
      type: "switch-unit",
      direction: "previous",
    });
    expect(shortcutAction(key("KeyY"))).toBeNull();
    expect(shortcutAction(key("Digit1"))).toBeNull();
  });

  test.each(["ctrlKey", "metaKey", "altKey"] as const)(
    "%s keeps production, army, and unit-switch shortcuts with the browser",
    (modifier) => {
      expect(shortcutAction(key("KeyR", { [modifier]: true }))).toBeNull();
      expect(shortcutAction(key("KeyG", { [modifier]: true }))).toBeNull();
      expect(shortcutAction(key("KeyT", { [modifier]: true }))).toBeNull();
      expect(shortcutAction(key("KeyC", { [modifier]: true }))).toBeNull();
      expect(shortcutAction(key("KeyN", { [modifier]: true }))).toBeNull();
      expect(
        shortcutAction(key("KeyN", { shiftKey: true, [modifier]: true })),
      ).toBeNull();
    },
  );

  test("typing in a dialog or text field is not a shortcut", () => {
    expect(shortcutAction(key("KeyR", { insideTextEntry: true }))).toBeNull();
    expect(shortcutAction(key("KeyG", { insideTextEntry: true }))).toBeNull();
    expect(shortcutAction(key("KeyT", { insideTextEntry: true }))).toBeNull();
    expect(shortcutAction(key("KeyC", { insideTextEntry: true }))).toBeNull();
    expect(shortcutAction(key("KeyN", { insideTextEntry: true }))).toBeNull();
    expect(
      shortcutAction(key("KeyN", { shiftKey: true, insideTextEntry: true })),
    ).toBeNull();
    expect(isTextEntryTarget(null)).toBe(false);
    // The page body and battlefield canvas are not text entry.
    expect(isTextEntryTarget(key("KeyR").target)).toBe(false);
  });

  test("a focused dropdown keeps its keys, like a text field (#620)", () => {
    // BattlefieldInput's own letter and group keys use this same rule.
    const insideSelect = {
      closest: (selector: string) =>
        selector.split(",").includes("select") ? {} : null,
    } as unknown as EventTarget;
    expect(isTextEntryTarget(insideSelect)).toBe(true);
  });
});

describe("build shortcut keys", () => {
  test("F, Q and Z start Turret, Sniper Tower and Port placement", () => {
    expect(BUILD_SHORTCUTS).toEqual({
      turret: "F",
      "sniper-tower": "Q",
      port: "Z",
    });
    expect(shortcutAction(key("KeyF"))).toEqual({
      type: "build",
      kind: "turret",
    });
    expect(shortcutAction(key("KeyQ"))).toEqual({
      type: "build",
      kind: "sniper-tower",
    });
    expect(shortcutAction(key("KeyZ"))).toEqual({
      type: "build",
      kind: "port",
    });
  });

  test("build keys do not reuse a key that already has a battlefield action", () => {
    // Pan (WASD), attack move, stop, headquarters, return view and the
    // Bulldozer's clear obstacle, plus the production and army shortcuts.
    const taken = new Set([
      ..."WASDEXHBC",
      ...Object.values(PRODUCTION_SHORTCUTS),
      SELECT_ARMY_SHORTCUT,
    ]);
    const keys = Object.values(BUILD_SHORTCUTS);
    expect(new Set(keys).size).toBe(keys.length);
    for (const letter of keys) expect(taken.has(letter)).toBe(false);
  });

  test.each(["ctrlKey", "metaKey", "altKey"] as const)(
    "%s keeps F, Q and Z with the browser (find, quit, undo)",
    (modifier) => {
      for (const code of ["KeyF", "KeyQ", "KeyZ"])
        expect(shortcutAction(key(code, { [modifier]: true }))).toBeNull();
    },
  );

  test("typing F, Q or Z in a dialog or text field does not build", () => {
    for (const code of ["KeyF", "KeyQ", "KeyZ"])
      expect(shortcutAction(key(code, { insideTextEntry: true }))).toBeNull();
  });
});

describe("build shortcut eligibility", () => {
  test("works only while the headquarters is the whole selection", () => {
    const { state, context } = running();
    expect(buildShortcutDecision(context)).toEqual({ ok: true });
    const sentinel = state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    const enemyHq = headquarters(state, 1)!;
    for (const selected of [
      [],
      [sentinel.id],
      [context.selected[0]!, sentinel.id],
      [enemyHq.id],
    ])
      expect(buildShortcutDecision({ ...context, selected })).toEqual({
        ok: false,
      });
  });

  test("a paused match explains why; before the start and after the end it does nothing", () => {
    const { state, context } = running();
    expect(buildShortcutDecision({ ...context, paused: true })).toEqual({
      ok: false,
      reason: "Resume the match to build.",
    });
    expect(buildShortcutDecision({ ...context, started: false })).toEqual({
      ok: false,
    });
    state.outcome = "red";
    expect(buildShortcutDecision(context)).toEqual({ ok: false });
  });

  test("credits are left to the Build button's own check, so a second press can still cancel", () => {
    const { state, context } = running();
    state.players[0].credits = 0;
    expect(buildShortcutDecision(context)).toEqual({ ok: true });
  });
});

describe("production shortcut eligibility", () => {
  test("queues only while the headquarters is the whole selection", () => {
    const { state, context } = running();
    expect(productionShortcutDecision(context, "soldier")).toEqual({
      ok: true,
    });
    const sentinel = state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    for (const selected of [
      [],
      [sentinel.id],
      [context.selected[0]!, sentinel.id],
    ])
      expect(
        productionShortcutDecision({ ...context, selected }, "soldier"),
      ).toEqual({ ok: false });
    // The enemy headquarters does not count as the player's.
    const enemyHq = headquarters(state, 1)!;
    expect(
      productionShortcutDecision(
        { ...context, selected: [enemyHq.id] },
        "soldier",
      ),
    ).toEqual({ ok: false });
  });

  test.each(["tank", "harvester"] as const)(
    "%s uses the same validation as its production button",
    (kind) => {
      const { state, hq, context } = running();
      expect(productionShortcutDecision(context, kind)).toEqual({ ok: true });
      state.players[0].credits = DEFINITIONS[kind].cost - 1;
      const expected = validateCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
        kind,
      });
      expect(expected.ok).toBe(false);
      expect(productionShortcutDecision(context, kind)).toEqual({
        ok: false,
        reason: (expected as { reason: string }).reason,
      });
      expect(
        productionShortcutDecision({ ...context, selected: [] }, kind),
      ).toEqual({ ok: false });
      expect(
        productionShortcutDecision({ ...context, paused: true }, kind),
      ).toEqual({
        ok: false,
        reason: "Resume the match to produce units.",
      });
    },
  );

  test("insufficient credits blocks with the button's validation reason", () => {
    const { state, hq, context } = running();
    state.players[0].credits = DEFINITIONS.soldier.cost - 1;
    const expected = validateCommand(state, {
      type: "produce",
      playerId: 0,
      tick: state.tick,
      headquartersId: hq.id,
      kind: "soldier",
    });
    expect(expected.ok).toBe(false);
    const decision = productionShortcutDecision(context, "soldier");
    expect(decision.ok).toBe(false);
    expect(decision).toEqual({
      ok: false,
      reason: (expected as { reason: string }).reason,
    });
  });

  test("a paused match is blocked with the button's reason", () => {
    const { context } = running();
    expect(
      productionShortcutDecision({ ...context, paused: true }, "soldier"),
    ).toEqual({ ok: false, reason: "Resume the match to produce units." });
  });

  test("before the start and after the end the key does nothing", () => {
    const { state, context } = running();
    expect(
      productionShortcutDecision({ ...context, started: false }, "soldier"),
    ).toEqual({ ok: false });
    state.outcome = "blue";
    expect(productionShortcutDecision(context, "soldier")).toEqual({
      ok: false,
    });
  });

  test("Select army and single-unit switch follow running-match eligibility", () => {
    const { state } = running();
    const base = { state, started: true, inspectingResult: false };
    expect(selectArmyShortcutAllowed(base)).toBe(true);
    expect(selectArmyShortcutAllowed({ ...base, started: false })).toBe(false);
    expect(selectArmyShortcutAllowed({ ...base, inspectingResult: true })).toBe(
      false,
    );
    expect(switchUnitShortcutAllowed(base)).toBe(true);
    expect(switchUnitShortcutAllowed({ ...base, started: false })).toBe(false);
    expect(switchUnitShortcutAllowed({ ...base, inspectingResult: true })).toBe(
      false,
    );
    state.outcome = "red";
    expect(selectArmyShortcutAllowed(base)).toBe(false);
    expect(switchUnitShortcutAllowed(base)).toBe(false);
  });
});

describe("one press, one command", () => {
  test("a duplicate delivery of the same event is ignored", () => {
    const guard = new KeyPressGuard();
    const press = { repeat: false };
    expect(guard.acceptsPress(press)).toBe(true);
    expect(guard.acceptsPress(press)).toBe(false);
    // A new physical press is a new event and is accepted.
    expect(guard.acceptsPress({ repeat: false })).toBe(true);
  });

  test("held-key repeats are ignored", () => {
    const guard = new KeyPressGuard();
    expect(guard.acceptsPress({ repeat: true })).toBe(false);
  });
});

describe("C is shared by Harvester production and Clear obstacle (#453)", () => {
  const harvester = { type: "produce", kind: "harvester" } as const;
  const clear = { type: "clear-obstacle" } as const;

  function field() {
    const { state, hq } = running();
    const sentinel = state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    const bulldozer = spawnEntity(state, "bulldozer", 0, {
      x: hq.x + 3000,
      y: hq.y,
    });
    return { state, hq, sentinel, bulldozer };
  }

  test("both actions are bound to the same physical key", () => {
    expect(CLEAR_OBSTACLE_SHORTCUT).toBe("C");
    expect(PRODUCTION_SHORTCUTS.harvester).toBe(CLEAR_OBSTACLE_SHORTCUT);
  });

  test("the headquarters as the whole selection queues a Harvester", () => {
    const { state, hq } = field();
    expect(
      battlefieldShortcut(key("KeyC"), {
        state,
        selected: [hq.id],
        clearingObstacle: false,
      }),
    ).toEqual(harvester);
  });

  test("any other selection keeps the Clear obstacle toggle", () => {
    const { state, hq, sentinel, bulldozer } = field();
    for (const selected of [
      [bulldozer.id],
      [bulldozer.id, sentinel.id],
      [sentinel.id],
      [hq.id, bulldozer.id],
      [],
    ])
      expect(
        battlefieldShortcut(key("KeyC"), {
          state,
          selected,
          clearingObstacle: false,
        }),
      ).toEqual(clear);
  });

  test("while Clear obstacle targets, C cancels it instead of producing", () => {
    // A defensive guard for the pure decision. In the game this state is
    // normally unreachable: updateClearObstacleButton cancels targeting as
    // soon as the selection holds no Bulldozer, so with the headquarters
    // selected `clearingObstacle` is already false and C queues a Harvester
    // (reported by shiraboodaei1 in the review of #460).
    const { state, hq } = field();
    expect(
      battlefieldShortcut(key("KeyC"), {
        state,
        selected: [hq.id],
        clearingObstacle: true,
      }),
    ).toEqual(clear);
  });

  test("an enemy headquarters selection never produces", () => {
    const { state } = field();
    const enemyHq = headquarters(state, 1)!;
    expect(
      battlefieldShortcut(key("KeyC"), {
        state,
        selected: [enemyHq.id],
        clearingObstacle: false,
      }),
    ).toEqual(clear);
  });

  test("modifiers and text entry still leave C alone", () => {
    const { state, hq } = field();
    for (const selected of [[hq.id], []]) {
      const context = { state, selected, clearingObstacle: false };
      for (const modifier of ["ctrlKey", "metaKey", "altKey"] as const)
        expect(
          battlefieldShortcut(key("KeyC", { [modifier]: true }), context),
        ).toBeNull();
      expect(
        battlefieldShortcut(key("KeyC", { insideTextEntry: true }), context),
      ).toBeNull();
    }
  });

  test("other keys resolve exactly as the plain key map", () => {
    const { state, bulldozer } = field();
    const context = { state, selected: [bulldozer.id], clearingObstacle: true };
    for (const code of [
      "KeyR",
      "KeyT",
      "KeyF",
      "KeyQ",
      "KeyZ",
      "KeyG",
      "KeyV",
      "KeyY",
      "Digit1",
    ])
      expect(battlefieldShortcut(key(code), context)).toEqual(
        shortcutAction(key(code)),
      );
  });
});
