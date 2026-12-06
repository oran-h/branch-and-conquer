import { beforeAll, describe, expect, it } from "vitest";
import { MAX_TACTICAL_MARKERS } from "../../apps/web/src/game/tactical-markers";

// #895: the Field manual explains personal tactical flags, and both the
// manual and the panel's counter take the limit from MAX_TACTICAL_MARKERS.

const TERM = "Place marker → tactical flags";
let manual = "";
let entry = "";
let markup = "";

beforeAll(async () => {
  // The manual shows the build label, which Vite defines for the app.
  (globalThis as { __BUILD_INFO__?: unknown }).__BUILD_INFO__ = {
    version: "test",
    revision: "0000000",
  };
  const { helpDialog } = await import("../../apps/web/src/ui/help-dialog");
  manual = helpDialog();
  const { tacticalMarkerMarkup } =
    await import("../../apps/web/src/ui/tactical-marker-controls");
  markup = tacticalMarkerMarkup();
  entry = new RegExp(`<dt>${TERM}</dt><dd>(.*?)</dd>`).exec(manual)?.[1] ?? "";
});

describe("Field manual tactical flags entry (#895)", () => {
  it("is in the manual once, under its own title", () => {
    expect(entry).not.toBe("");
    expect(manual.split(`<dt>${TERM}</dt>`)).toHaveLength(2);
  });

  it("states the limit from the constant", () => {
    expect(entry).toContain(`up to ${MAX_TACTICAL_MARKERS} flags at once`);
    expect(entry).toContain(`Flag 1 to ${MAX_TACTICAL_MARKERS}`);
    // Anchor for the current limit, so a broken template cannot pass.
    expect(MAX_TACTICAL_MARKERS).toBe(5);
    expect(entry).toContain("up to 5 flags");
  });

  it("covers placing, cancelling, jumping, removing, privacy and resets", () => {
    expect(entry).toContain("Press Place marker above the minimap");
    expect(entry).toContain("right click, Escape or the button again cancels");
    expect(entry).toContain("centre the camera on it (B goes back)");
    expect(entry).toContain("× to remove it");
    expect(entry).toContain("the others keep their numbers");
    expect(entry).toContain("the opponent never sees them");
    expect(entry).toContain("a new match or a loaded save starts with none");
  });
});

describe("tactical flag counter (#895)", () => {
  it("starts at zero out of the constant", () => {
    expect(markup).toContain(
      `<span id="tactical-marker-count">0 / ${MAX_TACTICAL_MARKERS}</span>`,
    );
  });
});
