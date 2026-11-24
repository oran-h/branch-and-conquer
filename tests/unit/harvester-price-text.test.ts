import { DEFINITIONS, isHarvester } from "../../packages/content/src";
import type { EntityKind } from "../../packages/shared/src";
import { describe, expect, it, vi } from "vitest";
import { almanacEntry } from "../../apps/web/src/ui/almanac-data";
import { helpDialog } from "../../apps/web/src/ui/help-dialog";

// The build stamp is a Vite define, absent under Vitest.
vi.mock("../../apps/web/src/build-info", () => ({
  BUILD_INFO: { version: "test", revision: "0000000" },
  BUILD_LABEL: "test · 0000000",
  REPOSITORY_URL: "https://github.com/dk8827/branch-and-conquer",
}));

// Issue #278: harvest units have an escalating price, so the Almanac headline
// shows their base cost and the Almanac and field manual explain the rule in
// the same words.
const priced = (Object.keys(DEFINITIONS) as EntityKind[]).filter(
  (kind) => DEFINITIONS[kind].cost > 0,
);

describe("harvest price wording", () => {
  it.each(priced)("labels the headline cost of %s", (kind) => {
    const { headline } = almanacEntry(kind);
    const label = isHarvester(kind) ? "Base cost" : "Cost";
    const other = isHarvester(kind) ? "Cost" : "Base cost";
    expect(headline).toContainEqual({
      label,
      value: `◆ ${DEFINITIONS[kind].cost}`,
    });
    expect(headline.map((stat) => stat.label)).not.toContain(other);
  });

  it.each<EntityKind>(["harvester", "heavy-harvester"])(
    "explains in the %s note that cancelling also lowers the price",
    (kind) => {
      const { note } = almanacEntry(kind);
      expect(note).toContain(
        "Losing, selling or cancelling one lowers the price again.",
      );
      expect(note).toContain("Your first two harvest units");
    },
  );

  it("uses the Almanac's words in the field manual", () => {
    const html = helpDialog();
    expect(html).toContain("Your first two harvest units");
    expect(html).not.toContain("Your first 2 harvest units");
    expect(html).toContain(
      "Losing, selling or cancelling one lowers the price again.",
    );
  });
});
