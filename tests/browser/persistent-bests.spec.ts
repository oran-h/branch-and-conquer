import { expect, test, type Page } from "@playwright/test";
import { openResultDetails } from "./menu-helpers";

// #779: a personal best and "Matches played" outlive the list of the newest
// 20 matches, and a ruleset whose totals were dropped never reads as
// all-time. Fast storage cases are in tests/unit/persistent-bests.test.ts.

const clock = (tick: number) => {
  const seconds = Math.floor(tick / 20);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
};

async function open(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
}

/** A staged victory after `ticks`, as in personal-bests.spec.ts. */
async function victory(page: Page, ticks: number) {
  if (await page.locator("#result-screen").isVisible())
    await page.getByRole("button", { name: /Play again/ }).click();
  else await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    view.state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 1 && e.kind === "headquarters",
    ).health = 0;
  });
  const end = await page.evaluate(() => window.__BAC__!.advance(1));
  expect(end.outcome).toBe("blue");
  await expect(page.locator("#result-screen")).toBeVisible();
  await openResultDetails(page);
  return page.evaluate(() => window.__BAC__!.snapshot().state.tick);
}

/**
 * Records finished matches through the game's own storage code, as if they
 * had been played: `count` of them, under `ruleset` or these rules.
 */
const recordMatches = (page: Page, count: number, ruleset: string | null) =>
  page.evaluate(
    async ([count, ruleset]) => {
      const path = "/src/records.ts";
      const records = await import(/* @vite-ignore */ path);
      const store = records.browserRecordStore();
      const [own] = JSON.parse(localStorage.getItem(records.RECORDS_KEY)!);
      for (let i = 0; i < (count as number); i++)
        records.recordMatch(store, {
          ...own,
          ruleset: ruleset ?? own.ruleset,
          tick: own.tick + 100 + i,
          outcome: i % 2 ? "red" : "blue",
        });
    },
    [count, ruleset] as const,
  );

test("a best and the match count outlive the newest 20 matches (#779)", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page);
  const record = page.locator("#result-record");
  const partial = page.locator("#result-bests-partial");

  const firstWin = await victory(page, 600);
  await expect(record).toHaveText("Matches played 1 · won 1");
  await expect(partial).toBeHidden();

  // 25 newer matches: 15 under these rules, 10 under another ruleset. The
  // first victory is no longer in the recent list.
  await recordMatches(page, 15, null);
  await recordMatches(page, 10, "older-rules");
  const listed = await page.evaluate(
    () => JSON.parse(localStorage.getItem("bac-records")!) as unknown[],
  );
  expect(listed).toHaveLength(20);

  // A slower victory: the first best and every match are still counted.
  await page.reload();
  await page.waitForFunction(() => !!window.__BAC__);
  await victory(page, 2400);
  await expect(record).toHaveText("Matches played 17 · won 10");
  await expect(page.locator("#best-time")).toHaveText(clock(firstWin));
  await expect(page.locator("#best-time .best-new")).toHaveCount(0);
  await expect(page.locator("#best-celebration")).toBeHidden();
  await expect(partial).toBeHidden();
  await page
    .locator("#result-screen .start-card")
    .screenshot({ path: info.outputPath("bests-kept.png") });

  // Ten other rulesets push these rules out of the kept totals. Played
  // again, they show what is still known and say it may not be all-time.
  await page.evaluate(async () => {
    const path = "/src/records.ts";
    const records = await import(/* @vite-ignore */ path);
    const store = records.browserRecordStore();
    const [own] = JSON.parse(localStorage.getItem(records.RECORDS_KEY)!);
    for (let i = 0; i < records.RULESET_LIMIT; i++)
      records.recordMatch(store, { ...own, ruleset: `newer-rules-${i}` });
  });
  await victory(page, 2400);
  await expect(partial).toBeVisible();
  await expect(partial).toHaveText(
    "Older matches with these rules are no longer kept, so these totals and bests may not be all-time.",
  );
  await expect(page.locator("#best-time .best-new")).toHaveCount(0);
  const card = (await page
    .locator("#result-screen .start-card")
    .boundingBox())!;
  expect(card.y + card.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(page.locator("#restart")).toBeInViewport();
  await page
    .locator("#result-screen .start-card")
    .screenshot({ path: info.outputPath("bests-partial.png") });

  // A faster victory beats the remembered best, but is not claimed as an
  // all-time personal best.
  await victory(page, 300);
  await expect(page.locator("#best-time .best-new")).toHaveText("New best");
  await expect(page.locator("#best-celebration")).toBeVisible();
  await expect(page.locator("#best-celebration")).toHaveText(
    "Well done! New best among remembered matches.",
  );
  await expect(partial).toBeVisible();

  // Clear records removes both entries.
  await page.getByRole("button", { name: "Clear records" }).click();
  await expect(record).toHaveText("Matches played 0 · won 0");
  await expect(partial).toBeHidden();
  expect(
    await page.evaluate(() => [
      localStorage.getItem("bac-records"),
      localStorage.getItem("bac-records-bests"),
    ]),
  ).toEqual([null, null]);
  expect(errors).toEqual([]);
});
