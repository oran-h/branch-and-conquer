import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../../apps/web/src/diagnostics", () => ({ recordCommand: vi.fn() }));
vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../apps/web/src/build-info", () => ({
  BUILD_INFO: { version: "test", revision: "test" },
  BUILD_LABEL: "test",
  REPOSITORY_URL: "https://example.test",
}));
import {
  resetSelection,
  setSelection,
  view,
} from "../../apps/web/src/game/session";
import { ownSelection } from "../../apps/web/src/input/own-selection";

afterEach(() => {
  resetSelection();
});

describe("single selection writer and version (#565)", () => {
  it("keeps array identity and version unchanged when given identical IDs", () => {
    setSelection([3, 7]);
    const ref = view.selected;
    const version = view.selectionVersion;

    expect(setSelection([3, 7])).toBe(false);
    expect(view.selected).toBe(ref);
    expect(view.selectionVersion).toBe(version);
  });

  it("increments version on content or order changes and copies the input", () => {
    const input = [3, 7];
    expect(setSelection(input)).toBe(true);
    const v1 = view.selectionVersion;

    input.push(99);
    expect(view.selected).toEqual([3, 7]);

    expect(setSelection([7, 3])).toBe(true);
    expect(view.selectionVersion).toBe(v1 + 1);
    expect(view.selected).toEqual([7, 3]);
  });

  it("distinguishes clear-and-restore from an unchanged selection", () => {
    setSelection([3]);
    const before = view.selectionVersion;

    expect(setSelection([])).toBe(true);
    expect(setSelection([3])).toBe(true);
    expect(view.selectionVersion).toBe(before + 2);
  });

  it("leaves version untouched on idle pruning frames and increments once when a unit dies", () => {
    const entities = [
      { id: 1, owner: 0 as const },
      { id: 2, owner: 0 as const },
      { id: 3, owner: 1 as const },
    ];
    setSelection([1, 2]);
    const ref = view.selected;
    const before = view.selectionVersion;

    expect(setSelection(ownSelection(view.selected, entities))).toBe(false);
    expect(view.selected).toBe(ref);
    expect(view.selectionVersion).toBe(before);

    const afterLoss = [{ id: 1, owner: 0 as const }];
    expect(setSelection(ownSelection(view.selected, afterLoss))).toBe(true);
    expect(view.selected).toEqual([1]);
    expect(view.selectionVersion).toBe(before + 1);
  });

  it("advances version unconditionally on resetSelection across match boundaries", () => {
    resetSelection();
    expect(view.selected).toEqual([]);
    const before = view.selectionVersion;

    resetSelection();
    expect(view.selected).toEqual([]);
    expect(view.selectionVersion).toBe(before + 1);
  });

  it("routes direct view.selected assignments through setSelection", () => {
    view.selected = [4, 5];
    const ref = view.selected;
    const before = view.selectionVersion;

    view.selected = [4, 5];
    expect(view.selected).toBe(ref);
    expect(view.selectionVersion).toBe(before);

    view.selected = [4];
    expect(view.selectionVersion).toBe(before + 1);
  });
});
