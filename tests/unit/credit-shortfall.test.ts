import { expect, test } from "vitest";
import { shortfallText } from "../../apps/web/src/ui/credit-shortfall";
import { detailMarkup } from "../../apps/web/src/ui/production-detail";

// #604: the detail line says how many credits are missing and roughly how
// long the current income takes to cover them.

test("says nothing when no credits are missing", () => {
  expect(shortfallText(0, 1500)).toBe("");
  expect(shortfallText(-20, 1500)).toBe("");
});

test("gives only the missing amount while there is no income", () => {
  expect(shortfallText(338, 0)).toBe("338 more credits needed");
  expect(shortfallText(1, 0)).toBe("1 more credit needed");
  expect(shortfallText(2500, 0)).toBe("2,500 more credits needed");
});

test("adds a rounded-up wait at the current income", () => {
  // 338 credits at 1,500 per minute: 13.52 s, shown as 14 s.
  expect(shortfallText(338, 1500)).toBe(
    "338 more credits needed · about 14 s at the current income",
  );
  // Two minutes or more is shown in whole minutes, rounded up.
  expect(shortfallText(2500, 1000)).toBe(
    "2,500 more credits needed · about 3 min at the current income",
  );
});

test("the detail line shows the shortfall under the reason, as text", () => {
  expect(
    detailMarkup("soldier", "Not enough credits.", "30 more credits needed"),
  ).toBe(
    "<strong>Sentinel</strong> Basic combat unit<em>Not enough credits.</em>" +
      '<small class="credit-shortfall">30 more credits needed</small>',
  );
  // No shortfall without a blocking reason, and never markup.
  expect(detailMarkup("soldier", "", "30 more credits needed")).not.toContain(
    "credit-shortfall",
  );
  expect(detailMarkup("tank", "Not enough credits.", "<b>")).toContain(
    '<small class="credit-shortfall">&lt;b&gt;</small>',
  );
});
