import { describe, expect, it } from "vitest";
import { BUILD_RADIUS_TILES } from "../../packages/content/src/index";
import { TILE } from "../../packages/shared/src/index";
import { alertLocation } from "../../apps/web/src/game/attack-alert-location";

const HQ = { x: 30 * TILE, y: 30 * TILE };
const at = (dx: number, dy: number) => ({
  x: HQ.x + dx * TILE,
  y: HQ.y + dy * TILE,
});

describe("where an attack alert happened, from headquarters (#752)", () => {
  // Screen coordinates: north is towards smaller y.
  it.each([
    [0, -20, "north of HQ"],
    [20, -20, "north-east of HQ"],
    [20, 0, "east of HQ"],
    [20, 20, "south-east of HQ"],
    [0, 20, "south of HQ"],
    [-20, 20, "south-west of HQ"],
    [-20, 0, "west of HQ"],
    [-20, -20, "north-west of HQ"],
    [20, -4, "east of HQ"],
  ])("names the direction of %i, %i tiles", (dx, dy, words) => {
    expect(alertLocation(at(dx, dy), HQ)).toBe(words);
  });

  it("says near HQ within the building radius, and not beyond it", () => {
    expect(alertLocation(at(0, 0), HQ)).toBe("near HQ");
    expect(alertLocation(at(BUILD_RADIUS_TILES, 0), HQ)).toBe("near HQ");
    expect(alertLocation(at(BUILD_RADIUS_TILES + 1, 0), HQ)).toBe("east of HQ");
  });
});
