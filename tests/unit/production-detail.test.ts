import { expect, test } from "vitest";
import {
  chooseDetail,
  detailMarkup,
  idleMarkup,
  movedPointer,
} from "../../apps/web/src/ui/production-detail";

test("the detail line names the unit, describes it and gives the blocking reason", () => {
  expect(detailMarkup(null, "")).toBe("Point or tab to a unit for details.");
  expect(detailMarkup("tank", "")).toBe(
    "<strong>Tank</strong> Heavy armored unit",
  );
  expect(detailMarkup("soldier", "Not enough credits.")).toBe(
    "<strong>Sentinel</strong> Basic combat unit<em>Not enough credits.</em>",
  );
  // A reason is text, never markup.
  expect(detailMarkup("tank", "<b>&")).toContain("<em>&lt;b&gt;&amp;</em>");
});

test("with nothing pointed at, the line prompts, then lists blocked units by reason", () => {
  const prompt = "Point or tab to a unit for details.";
  const free = { soldier: "", tank: "", harvester: "" };
  expect(idleMarkup(free)).toBe(prompt);
  expect(
    idleMarkup({
      soldier: "",
      tank: "Not enough credits.",
      harvester: "Not enough credits.",
    }),
  ).toBe(`${prompt}<em>Tank, Harvester: Not enough credits.</em>`);
  // One reason for every unit is said once, without the list of names.
  expect(
    idleMarkup({
      soldier: "Resume the match to produce units.",
      tank: "Resume the match to produce units.",
    }),
  ).toBe(`${prompt}<em>Resume the match to produce units.</em>`);
  expect(
    idleMarkup({
      soldier: "Queue full.",
      tank: "Not enough credits.",
      harvester: "",
    }),
  ).toBe(
    `${prompt}<em>Sentinel: Queue full.</em><em>Tank: Not enough credits.</em>`,
  );
});

test("the latest input decides which tile the line describes", () => {
  // Hover Sentinel, then Tab to Tank with the pointer still resting there.
  expect(chooseDetail("soldier", null, "pointer")).toBe("soldier");
  expect(chooseDetail("soldier", "tank", "focus")).toBe("tank");
  // Moving the pointer again takes the line back.
  expect(chooseDetail("harvester", "tank", "pointer")).toBe("harvester");
  // Pointer outside the grid: focus is shown whichever came last.
  expect(chooseDetail(null, "tank", "pointer")).toBe("tank");
  // Focus left the grid: the resting pointer is shown.
  expect(chooseDetail("soldier", null, "focus")).toBe("soldier");
  expect(chooseDetail(null, null, "focus")).toBeNull();
});

test("a remembered tile the current producer does not show is never described (#403)", () => {
  // The reasons list only the tiles shown: base units at the headquarters,
  // ships at a Port.
  const atHeadquarters = { soldier: "", tank: "Not enough credits." };
  const atPort = { gunboat: "" };
  // The pointer rested on Gunboat at the Port, then a control-group key
  // selected the headquarters without moving it: no Gunboat details.
  expect(chooseDetail("gunboat", null, "pointer", atHeadquarters)).toBeNull();
  // The other way: Tab focused Tank at the headquarters, then the Port.
  expect(chooseDetail(null, "tank", "focus", atPort)).toBeNull();
  // A stale input gives way to the other one when that tile is shown.
  expect(chooseDetail("gunboat", "tank", "pointer", atHeadquarters)).toBe(
    "tank",
  );
  expect(chooseDetail("soldier", "gunboat", "focus", atHeadquarters)).toBe(
    "soldier",
  );
  // Shown tiles behave as before.
  expect(chooseDetail("soldier", "tank", "focus", atHeadquarters)).toBe("tank");
  expect(chooseDetail("gunboat", null, "pointer", atPort)).toBe("gunboat");
});

test("a pointer event at the cursor's last position is not a move", () => {
  // Content scrolling or reflowing under a resting cursor fires pointer
  // events at the same spot; only a real change of position is a move.
  expect(movedPointer(null, 10, 20)).toBe(true);
  expect(movedPointer({ x: 10, y: 20 }, 10, 20)).toBe(false);
  expect(movedPointer({ x: 10, y: 20 }, 11, 20)).toBe(true);
  expect(movedPointer({ x: 10, y: 20 }, 10, 19)).toBe(true);
});
