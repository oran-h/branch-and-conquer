import { expect, test } from "@playwright/test";
import type { Entity } from "../../packages/shared/src/entities";

test("mixed squad can be filtered by type, commanded, and restored", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);

  const ids = await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    const own = view.state.entities.filter(
      (e: Entity) => e.owner === 0 && e.kind === "soldier",
    );
    const harvester = view.state.entities.find(
      (e: Entity) => e.owner === 0 && e.kind === "harvester",
    );
    if (!own[0] || !own[1] || !harvester)
      throw new Error("Expected a starting mixed squad");
    view.selected = [own[0].id, own[1].id, harvester.id];
    return { soldiers: [own[0].id, own[1].id], harvester: harvester.id };
  });
  const filter = page.getByRole("group", {
    name: "Filter selected units by type",
  });
  await expect(filter).toBeVisible();
  await expect(
    filter.getByRole("button", { name: "Select Sentinel only" }),
  ).toContainText("2");
  await expect(
    filter.getByRole("button", { name: "Select Harvester only" }),
  ).toContainText("1");

  await filter.getByRole("button", { name: "Select Sentinel only" }).click();
  await expect
    .poll(async () => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual(ids.soldiers);
  await filter.getByRole("button", { name: "Select Harvester only" }).click();
  await expect
    .poll(async () => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([ids.harvester]);
  await filter.getByRole("button", { name: "Restore mixed selection" }).click();
  await expect
    .poll(async () => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([...ids.soldiers, ids.harvester]);

  // New player selection should not reopen a previously filtered group.
  await page.keyboard.press("Escape");
  await expect(filter).toBeHidden();
});
