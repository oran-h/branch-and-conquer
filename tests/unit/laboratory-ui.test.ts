import { describe, expect, test } from "vitest";
import {
  DEFINITIONS,
  LABORATORY_SQUAD_LIMIT,
} from "../../packages/content/src/index";
import {
  createGame,
  createLaboratory,
  hashState,
} from "../../packages/simulation/src/index";
import { playLaboratory } from "../../packages/computer-ai/src/index";
import { LaboratoryDraft } from "../../apps/web/src/ui/laboratory-draft";
import { laboratoryResultText } from "../../apps/web/src/ui/laboratory-result";
import { recordOf } from "../../apps/web/src/records";
import { canSave } from "../../apps/web/src/saved-game";

// Combat laboratory interface (#629): the squad picker's rules, the result
// card's wording, and keeping laboratory fights out of records and saves.

describe("combat laboratory squad picker", () => {
  test("opens on armor against infantry and prices each side", () => {
    const draft = new LaboratoryDraft();
    expect(draft.squads[0]).toEqual(["tank", "tank"]);
    expect(draft.squads[1]).toHaveLength(6);
    expect(draft.cost(0)).toBe(2 * DEFINITIONS.tank.cost);
    expect(draft.cost(1)).toBe(6 * DEFINITIONS.soldier.cost);
  });

  test("keeps each squad between one unit and the limit", () => {
    const draft = new LaboratoryDraft([["soldier"], ["soldier"]]);
    expect(draft.remove(0, 0)).toBe(false);
    for (let i = 1; i < LABORATORY_SQUAD_LIMIT; i++)
      expect(draft.add(0, "tank")).toBe(true);
    expect(draft.canAdd(0)).toBe(false);
    expect(draft.add(0, "tank")).toBe(false);
    expect(draft.squads[0]).toHaveLength(LABORATORY_SQUAD_LIMIT);
    expect(draft.remove(0, 0)).toBe(true);
    expect(draft.squads[0][0]).toBe("tank");
    expect(draft.remove(0, 99)).toBe(false);
  });

  test("refuses kinds a laboratory squad cannot use", () => {
    const draft = new LaboratoryDraft([["soldier"], ["soldier"]]);
    expect(draft.add(1, "harvester")).toBe(false);
    expect(draft.add(1, "aircraft")).toBe(false);
    expect(draft.squads[1]).toEqual(["soldier"]);
  });

  test("hands out a copy, so later edits do not change a started fight", () => {
    const draft = new LaboratoryDraft([["soldier"], ["tank"]]);
    const setup = draft.setup();
    draft.add(0, "tank");
    expect(setup.squads[0]).toEqual(["soldier"]);
    expect(hashState(createLaboratory(setup))).toBe(
      hashState(createLaboratory({ squads: [["soldier"], ["tank"]] })),
    );
  });
});

describe("combat laboratory results", () => {
  test("name the winning squad with credits, survivors and time", () => {
    const state = createLaboratory({
      squads: [["tank", "tank"], Array(6).fill("soldier")],
    });
    expect(laboratoryResultText(state)).toBeNull();
    playLaboratory(state);
    const text = laboratoryResultText(state)!;
    expect(text.title).toBe("Blue wins.");
    expect(text.kicker).toBe("BLUE SQUAD PREVAILED");
    expect(text.description).toContain("Blue 2/2 left (600 credits)");
    expect(text.description).toContain("Red 0/6 left (540 credits)");
    expect(text.description).toContain("#343");
  });

  test("report a draw at the tick limit", () => {
    const state = createLaboratory({
      squads: [["rpg-soldier"], ["rpg-soldier"]],
    });
    playLaboratory(state);
    expect(laboratoryResultText(state)!.title).toBe("Draw.");
  });

  test("are absent outside the laboratory", () => {
    const state = createGame();
    state.outcome = "blue";
    expect(laboratoryResultText(state)).toBeNull();
  });

  test("are never recorded or saved", () => {
    const state = createLaboratory({ squads: [["tank"], ["soldier"]] });
    expect(canSave(state, false)).toBe(false);
    playLaboratory(state);
    expect(state.outcome).not.toBe("playing");
    expect(recordOf(state)).toBeUndefined();
  });
});
