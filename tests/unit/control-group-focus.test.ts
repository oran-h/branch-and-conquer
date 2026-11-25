import { describe, expect, it, vi } from "vitest";
import { createGame } from "../../packages/simulation/src/index";
import {
  DOUBLE_PRESS_MS,
  groupFocus,
  isDoublePress,
} from "../../apps/web/src/input/control-group-focus";
import {
  assignControlGroup,
  clearControlGroups,
  forgetGroupPress,
  keyResetsGroupPress,
  recallControlGroup,
} from "../../apps/web/src/input/control-groups";
import { view } from "../../apps/web/src/game/session";

vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../apps/web/src/game/session", () => ({
  view: { selected: [], started: true, paused: false, message: "" },
}));

describe("double press of a control group (#438)", () => {
  const first = { slot: 3, at: 1000 };

  it("is the same group again within the window, its end included", () => {
    expect(isDoublePress(first, 3, 1000 + 1)).toBe(true);
    expect(isDoublePress(first, 3, 1000 + DOUBLE_PRESS_MS)).toBe(true);
  });

  it("is not a first press, a late press, or another group", () => {
    expect(isDoublePress(undefined, 3, 1000)).toBe(false);
    expect(isDoublePress(first, 3, 1000 + DOUBLE_PRESS_MS + 1)).toBe(false);
    expect(isDoublePress(first, 4, 1001)).toBe(false);
  });

  it("is not a press timed before the previous one", () => {
    expect(isDoublePress(first, 3, 999)).toBe(false);
  });
});

describe("where the camera centres for a group (#438)", () => {
  it("has nowhere to go for an empty group", () => {
    expect(groupFocus([])).toBeUndefined();
  });

  it("goes to a lone member", () => {
    expect(groupFocus([{ id: 7, x: 1500, y: 2500 }])).toEqual({
      x: 1500,
      y: 2500,
    });
  });

  it("lands on the member closest to the average, not on empty ground between two squads", () => {
    // Two squads far apart and one unit between them: the average (5000, 1600)
    // is open ground, and the unit at (5200, 1500) is the closest member.
    const members = [
      { id: 1, x: 1000, y: 1000 },
      { id: 2, x: 1200, y: 1000 },
      { id: 3, x: 5200, y: 1500 },
      { id: 4, x: 9000, y: 2000 },
      { id: 5, x: 8600, y: 2500 },
    ];
    expect(groupFocus(members)).toEqual({ x: 5200, y: 1500 });
  });

  it("breaks a tie by the lowest id, whatever the order", () => {
    const left = { id: 9, x: 1000, y: 0 };
    const right = { id: 4, x: 3000, y: 0 };
    expect(groupFocus([left, right])).toEqual({ x: 3000, y: 0 });
    expect(groupFocus([right, left])).toEqual({ x: 3000, y: 0 });
  });
});

/**
 * The group keys (BattlefieldInput) and the group bar's buttons
 * (ControlGroupPanel) both recall through `recallControlGroup` with their
 * event's time stamp, so they share one pair: a key press and a quick click
 * of the same group count as a double press, like two presses or two clicks.
 */
describe("one double-press pair for keys and the group bar (#438)", () => {
  function match() {
    clearControlGroups();
    view.state = createGame();
    view.started = true;
    view.paused = false;
    const soldiers = view.state.entities
      .filter((e) => e.owner === 0 && e.kind === "soldier")
      .map((e) => e.id);
    view.selected = soldiers;
    assignControlGroup(1);
    view.selected = view.state.entities
      .filter((e) => e.owner === 0 && e.kind === "headquarters")
      .map((e) => e.id);
    assignControlGroup(2);
    view.selected = [];
    return soldiers;
  }

  it("centres on the second recall of the same group within the window, from either input", () => {
    const soldiers = match();
    // A key press of 1, then a click on group 1's button 100 ms later.
    expect(recallControlGroup(1, 1000)).toBeUndefined();
    const focus = recallControlGroup(1, 1100);
    expect(focus).toEqual(
      groupFocus(view.state.entities.filter((e) => soldiers.includes(e.id))),
    );
    expect(view.selected).toEqual(soldiers);
  });

  it("does not centre for another group in between, or after the window", () => {
    match();
    expect(recallControlGroup(1, 1000)).toBeUndefined();
    expect(recallControlGroup(2, 1100)).toBeUndefined();
    expect(recallControlGroup(1, 1200)).toBeUndefined();
    expect(recallControlGroup(1, 1200 + DOUBLE_PRESS_MS + 1)).toBeUndefined();
  });

  it("starts over after a group is saved with Shift", () => {
    match();
    expect(recallControlGroup(1, 1000)).toBeUndefined();
    assignControlGroup(1);
    expect(recallControlGroup(1, 1100)).toBeUndefined();
  });
});

/**
 * Any other key between two recalls starts the pair over, but Enter or Space
 * on a focused group button activates that button, whose click recalls the
 * group: the pair must survive it (#441 review). Targets are stand-ins for
 * DOM elements: `closest` finds a group button only where one encloses them.
 */
describe("keys between two recalls of a group (#438)", () => {
  const onGroupButton = {
    closest: (selector: string) =>
      selector === "#control-groups [data-slot]" ? {} : null,
  } as unknown as EventTarget;
  const elsewhere = { closest: () => null } as unknown as EventTarget;

  it("keeps the pair for Enter or Space on a group button", () => {
    expect(keyResetsGroupPress({ key: "Enter", target: onGroupButton })).toBe(
      false,
    );
    expect(keyResetsGroupPress({ key: " ", target: onGroupButton })).toBe(
      false,
    );
  });

  it("starts over for Enter or Space anywhere else, and for any other key on a group button", () => {
    expect(keyResetsGroupPress({ key: "Enter", target: elsewhere })).toBe(true);
    expect(keyResetsGroupPress({ key: " ", target: null })).toBe(true);
    expect(keyResetsGroupPress({ key: "Escape", target: onGroupButton })).toBe(
      true,
    );
    expect(keyResetsGroupPress({ key: "a", target: onGroupButton })).toBe(true);
  });

  it("centres when a group button is activated twice from the keyboard", () => {
    clearControlGroups();
    view.state = createGame();
    view.started = true;
    view.paused = false;
    view.selected = view.state.entities
      .filter((e) => e.owner === 0 && e.kind === "soldier")
      .map((e) => e.id);
    assignControlGroup(1);
    view.selected = [];
    // Each activation is an Enter key and the button's click, which recalls
    // group 1. The battlefield's key handler sees the Enter in Phaser's next
    // frame, so its check falls between the two recalls either way.
    const activate = (at: number) => {
      if (keyResetsGroupPress({ key: "Enter", target: onGroupButton }))
        forgetGroupPress();
      return recallControlGroup(1, at);
    };
    expect(activate(1000)).toBeUndefined();
    expect(activate(1200)).toBeDefined();
  });
});
