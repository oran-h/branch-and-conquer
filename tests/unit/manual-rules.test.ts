import { beforeAll, describe, expect, it } from "vitest";
import {
  CRIPPLED_HEALTH_PERCENT,
  CRIPPLED_SPEED_PERCENT,
  DEFINITIONS,
  THIEF_STEAL_CAP,
  THIEF_STEAL_PERCENT,
  UNIT_KINDS,
  canBeCrippled,
  thiefTake,
} from "../../packages/content/src";
import { crippledVehicleNames } from "../../apps/web/src/ui/manual-rules";

// #866: the Field manual explains the Thief and crippled vehicles from the
// content constants and `canBeCrippled`, so retuning a rule keeps it correct.

let manual = "";

/** The description of the entry titled `term`, or "" when it is missing. */
function entry(term: string): string {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (
    new RegExp(`<dt>${escaped}</dt><dd>(.*?)</dd>`).exec(manual)?.[1] ?? ""
  );
}

beforeAll(async () => {
  // The manual shows the build label, which Vite defines for the app.
  (globalThis as { __BUILD_INFO__?: unknown }).__BUILD_INFO__ = {
    version: "test",
    revision: "0000000",
  };
  const { helpDialog } = await import("../../apps/web/src/ui/help-dialog");
  manual = helpDialog();
});

describe("Field manual Thief entry", () => {
  it("is in the manual once, under its own title", () => {
    expect(entry("Thief → enemy Refinery")).not.toBe("");
    expect(manual.split("<dt>Thief → enemy Refinery</dt>")).toHaveLength(2);
  });

  it("states the steal share and cap from the constants", () => {
    const text = entry("Thief → enemy Refinery");
    expect(text).toContain(`steals ${THIEF_STEAL_PERCENT}% of that player's`);
    expect(text).toContain(`rounded down, at most ${THIEF_STEAL_CAP}`);
    // The wording matches the rule it describes.
    expect(thiefTake(999)).toBe(Math.floor((999 * THIEF_STEAL_PERCENT) / 100));
    expect(thiefTake(100_000)).toBe(THIEF_STEAL_CAP);
    // Anchors for the current tuning, so a broken template cannot pass.
    expect(text).toContain("40%");
    expect(text).toContain("at most 400");
  });

  it("covers how to send it, being used up and waiting", () => {
    const text = entry("Thief → enemy Refinery");
    expect(text).toContain("right click a completed enemy Refinery");
    expect(text).toContain("is used up");
    expect(text).toContain("While they have no credits");
    expect(text).toContain("Iron Curtain");
  });
});

describe("Field manual crippled vehicles entry", () => {
  it("is in the manual once, under its own title", () => {
    expect(entry("Crippled vehicles")).not.toBe("");
    expect(manual.split("<dt>Crippled vehicles</dt>")).toHaveLength(2);
  });

  it("states the threshold and speed from the constants", () => {
    const text = entry("Crippled vehicles");
    expect(text).toContain(
      `below ${CRIPPLED_HEALTH_PERCENT}% of its maximum health`,
    );
    expect(text).toContain(`${CRIPPLED_SPEED_PERCENT}% of its speed`);
    expect(text).toContain(`${100 - CRIPPLED_SPEED_PERCENT}% slower`);
    // The threshold is strict.
    expect(text).toContain(
      `At exactly ${CRIPPLED_HEALTH_PERCENT}% it still moves at full speed`,
    );
    // Anchors for the current tuning; 60% was a stale figure (#866).
    expect(text).toContain("below 25%");
    expect(text).toContain("90% of its speed");
    expect(text).not.toContain("60%");
  });

  it("names exactly the vehicles canBeCrippled accepts", () => {
    const expected = UNIT_KINDS.filter(canBeCrippled).map(
      (kind) => DEFINITIONS[kind].name,
    );
    expect(crippledVehicleNames()).toEqual(expected);
    const text = entry("Crippled vehicles");
    for (const name of expected) expect(text).toContain(name);
    expect(expected).toContain(DEFINITIONS.tank.name);
    expect(expected).toContain(DEFINITIONS.artillery.name);
    // Harvesters and ships are exempt, and the text says so.
    for (const kind of [
      "harvester",
      "heavy-harvester",
      "gunboat",
      "warship",
      "jet-ski",
      "soldier",
    ] as const)
      expect(expected).not.toContain(DEFINITIONS[kind].name);
    expect(text).toContain("Harvesters are never crippled");
    expect(text).toContain("neither are ships");
  });
});

describe("Field manual Opponent difficulty and Tunnel entries", () => {
  it("documents Easy, Normal, and Hard under shared rules", () => {
    const text = entry("Opponent difficulty");
    expect(text).toContain("<b>Easy</b>");
    expect(text).toContain("<b>Normal</b>");
    expect(text).toContain("<b>Hard</b>");
    expect(text).toContain("same economy, unit, and fog-of-war rules");
  });

  it("places shared tunnel under the Buildings tab", () => {
    const text = entry("Buildings → Build shared tunnel");
    expect(text).toContain("Buildings tab");
    expect(entry("Headquarters: Build shared tunnel")).toBe("");
  });
});
