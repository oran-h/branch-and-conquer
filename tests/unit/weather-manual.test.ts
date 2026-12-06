import {
  CLEAR_TICKS,
  RAIN_SPEED_PERCENT,
  RAIN_TICKS,
} from "../../packages/content/src";
import { TICKS_PER_SECOND } from "../../packages/shared/src";
import { beforeAll, describe, expect, it } from "vitest";

// #730: the Field manual's weather entry is built from the weather constants,
// so retuning the rain cycle keeps the manual correct.

/** The same readable form the manual uses ("2 min 30 s", "45 s"). */
function readable(ticks: number): string {
  const total = Math.round(ticks / TICKS_PER_SECOND);
  const min = Math.floor(total / 60);
  const sec = total % 60;
  if (!min) return `${sec} s`;
  return sec ? `${min} min ${sec} s` : `${min} min`;
}

let entry = "";

beforeAll(async () => {
  // The manual shows the build label, which Vite defines for the app.
  (globalThis as { __BUILD_INFO__?: unknown }).__BUILD_INFO__ = {
    version: "test",
    revision: "0000000",
  };
  const { helpDialog } = await import("../../apps/web/src/ui/help-dialog");
  const match = /<dt>Rain and weather<\/dt><dd>(.*?)<\/dd>/.exec(helpDialog());
  entry = match?.[1] ?? "";
});

describe("Field manual weather entry", () => {
  it("exists with a title naming rain and weather", () => {
    expect(entry).not.toBe("");
  });

  it("states the cycle durations and slowdown from the constants", () => {
    expect(entry).toContain(`clear for ${readable(CLEAR_TICKS)}`);
    expect(entry).toContain(`rain for ${readable(RAIN_TICKS)}`);
    expect(entry).toContain(`${RAIN_SPEED_PERCENT}% of its speed`);
    expect(entry).toContain(`${100 - RAIN_SPEED_PERCENT}% slower`);
    // Anchors for the current tuning, so a broken formatter cannot pass.
    expect(readable(3000)).toBe("2 min 30 s");
    expect(readable(900)).toBe("45 s");
    expect(readable(3600)).toBe("3 min");
  });

  it("covers who is affected, stacking and the header badge", () => {
    expect(entry).toContain("same for both sides");
    expect(entry).toContain("ships and aircraft are not affected");
    expect(entry).toContain(
      "stacks with terrain slowdowns such as mud and forest",
    );
    expect(entry).toContain("header badge");
  });
});
