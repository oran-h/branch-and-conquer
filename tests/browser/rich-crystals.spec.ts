import { expect, test } from "@playwright/test";

test("documents rich crystal fields in the Field manual and hides unexplored rich deposits behind Fog of War", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/?seed=2026");
  await page
    .getByRole("combobox", { name: "Battlefield", exact: true })
    .selectOption("verdant-divide");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  // Rich mid-map deposits exist in authoritative state, but stay hidden in Fog of War at start.
  const startInfo = await page.evaluate(() => {
    const snap = window.__BAC__!.snapshot();
    const richAuth = snap.state.map.deposits.filter((d) => d.tier === "rich");
    const homeExplored = snap.state.explored[0]!;
    const width = snap.state.map.width;
    const richVisibleAtStart = richAuth.filter((d) => {
      const tx = Math.floor(d.x / 1000);
      const ty = Math.floor(d.y / 1000);
      return homeExplored[ty * width + tx] === 1;
    });
    return {
      richCount: richAuth.length,
      richVisibleAtStart: richVisibleAtStart.length,
    };
  });
  expect(startInfo.richCount).toBe(2);
  expect(startInfo.richVisibleAtStart).toBe(0);

  // Field manual clearly explains rich crystal fields with both color and shape/value cues.
  await page.locator("#help").click();
  const manual = page.locator("#help-dialog");
  await expect(manual).toBeVisible();
  await expect(manual).toContainText("Rich crystal fields");
  await expect(manual).toContainText("diamond emblem");
  await expect(manual).toContainText("150 credits per Harvester load");
  expect(errors).toEqual([]);
});
