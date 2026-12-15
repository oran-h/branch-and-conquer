import { expect, test, type Page } from "@playwright/test";
import type { view as View } from "../../apps/web/src/game/session";

// #943: Map scan and Recon drone are base-wide Abilities, like Airstrike
// (#444). With nothing selected, a combat unit selected or the headquarters
// selected, both appear in the Abilities tab and act from the player's own
// headquarters: an accepted recon route, an accepted scan, and the scan
// disabled with its reason while it is active.

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot());

/** Both tiles are in the Abilities tab, scrolled into view and visible. */
async function expectBothShown(page: Page) {
  await page.locator("#production-group-toggle-abilities").click();
  for (const id of ["#map-scan", "#recon-drone"]) {
    const tile = page.locator(id);
    await expect(tile).not.toHaveAttribute("hidden");
    await tile.scrollIntoViewIfNeeded();
    await expect(tile).toBeVisible();
  }
}

test("Map scan and Recon drone appear and work without the headquarters selected", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  // The scan and a recon route cost more than the starting credits.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    view.state.players[0].credits = 2000;
  });
  const scan = page.locator("#map-scan");
  const recon = page.locator("#recon-drone");
  const message = page.locator("#message");
  const ownHq = (await snapshot(page)).state.entities.find(
    (e) => e.kind === "headquarters" && e.owner === 0,
  )!;
  const soldierPoint = await page.evaluate(() =>
    window.__BAC__!.screenPoint(3)!,
  );

  // Nothing selected -> a soldier selected -> the headquarters selected.
  expect((await snapshot(page)).selected).toEqual([]);
  await expectBothShown(page);
  await expect(scan).toBeEnabled();
  await expect(recon).toBeEnabled();

  await page.mouse.click(soldierPoint.x, soldierPoint.y);
  await expect(page.locator("#selection-title")).not.toHaveText("Headquarters");
  const picked = await snapshot(page);
  expect(picked.selected).toHaveLength(1);
  expect(
    picked.state.entities.find((e) => e.id === picked.selected[0])?.kind,
  ).not.toBe("headquarters");
  await expectBothShown(page);

  const hqPoint = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    ownHq.id,
  );
  await page.mouse.click(hqPoint.x, hqPoint.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await expectBothShown(page);

  // Back to a soldier: the recon route is launched from the own headquarters.
  await page.mouse.click(soldierPoint.x, soldierPoint.y);
  await expect(page.locator("#selection-title")).not.toHaveText("Headquarters");
  await expectBothShown(page);
  await recon.click();
  await expect(recon).toHaveAttribute("aria-pressed", "true");
  for (const pixels of [120, 260])
    await page.mouse.click(soldierPoint.x + pixels, soldierPoint.y);
  await page.keyboard.press("Enter");
  await expect(message).toHaveText("Recon drone launched.");
  await page.evaluate(() => window.__BAC__!.advance(1));
  const launched = (await snapshot(page)).state.recons;
  expect(launched).toHaveLength(1);
  expect(launched[0]).toMatchObject({ owner: 0, headquartersId: ownHq.id });
  expect(launched[0]!.route).toHaveLength(2);

  // The scan is accepted from the own headquarters, then disabled while active.
  await scan.scrollIntoViewIfNeeded();
  await expect(scan).toBeEnabled();
  await scan.click();
  await expect(message).toHaveText("Map scan ordered.");
  // Pause so the five-second scan cannot end before it is checked.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(1));
  const state = (await snapshot(page)).state;
  expect(state.players[0]!.scanUntil ?? 0).toBeGreaterThan(state.tick);
  await expect(scan).toBeDisabled();
  await expect(scan).toHaveAttribute("title", "A map scan is already active.");
  await expect(scan).not.toHaveAttribute("hidden");

  expect(errors).toEqual([]);
});
