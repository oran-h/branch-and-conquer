import { describe, expect, it } from "vitest";
import { ownSelection } from "../../apps/web/src/input/own-selection";

/**
 * The player's selection holds only pieces the player still owns (#365 phase
 * 2): a captured building stays observed, but it is no longer theirs.
 */
describe("own selection", () => {
  const entities = [
    { id: 1, owner: 0 as const },
    { id: 2, owner: 0 as const },
    { id: 3, owner: 1 as const },
  ];

  it("keeps ids of the player's own pieces in order", () => {
    expect(ownSelection([2, 1], entities)).toEqual([2, 1]);
  });

  it("drops a piece that changed owner, though it is still observed", () => {
    expect(ownSelection([1, 3], entities)).toEqual([1]);
  });

  it("drops ids that no longer exist", () => {
    expect(ownSelection([1, 99], entities)).toEqual([1]);
  });
});
