import { DEFINITIONS, isHarvester } from "../../packages/content/src";
import { describe, expect, it } from "vitest";
import { almanacEntry } from "../../apps/web/src/ui/almanac-data";

// Issue #278: distinguish harvest base prices from ordinary flat costs.
const priced = ["tank", "harvester", "heavy-harvester"] as const;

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
});
