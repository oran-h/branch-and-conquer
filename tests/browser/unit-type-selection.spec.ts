import { expect, test } from "@playwright/test";
import type { Entity } from "../../packages/shared/src/entities";

test("mixed squad can be filtered by type, commanded, and restored", async ({
  page,
}) => {
  test.setTimeout(120_000);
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

  // Queue units and form a 4-kind mixed squad to check sidebar overflow bounds.
  for (let i = 0; i < 3; i++) {
    await page.locator("#produce-soldier").click();
  }
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    const soldiers = view.state.entities.filter(
      (e: Entity) => e.owner === 0 && e.kind === "soldier",
    );
    const harvester = view.state.entities.find(
      (e: Entity) => e.owner === 0 && e.kind === "harvester",
    );
    const kinds = ["scout", "artillery", "machine-gunner"] as const;
    const mixedIds: number[] = harvester ? [harvester.id] : [];
    for (let i = 0; i < soldiers.length && i < kinds.length; i++) {
      soldiers[i]!.kind = kinds[i]!;
      mixedIds.push(soldiers[i]!.id);
    }
    view.selected = mixedIds;
  });
  await expect(
    filter.getByRole("button", { name: "Select Scout only" }),
  ).toBeVisible();
  await filter.getByRole("button", { name: "Select Scout only" }).click();
  await expect(
    filter.getByRole("button", { name: "Restore mixed selection" }),
  ).toBeVisible();
  const fitsSidebar = await page
    .locator(".sidebar")
    .evaluate((el) => el.scrollHeight <= el.clientHeight);
  expect(fitsSidebar).toBe(true);

  // Escape after losing all filtered units still clears the stored filter.
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    for (const id of view.selected) {
      const entity = view.state.entities.find((e: Entity) => e.id === id);
      if (entity) entity.health = 0;
    }
    window.__BAC__!.advance(1);
  });
  await expect(filter).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(filter).toBeHidden();

  // Filter state does not leak across match restart even when entity IDs are reused.
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    const harvester = view.state.entities.find(
      (e: Entity) => e.owner === 0 && e.kind === "harvester",
    );
    const artillery = view.state.entities.find(
      (e: Entity) => e.owner === 0 && e.kind === "artillery",
    );
    if (!harvester || !artillery) throw new Error("Expected mixed survivors");
    view.selected = [harvester.id, artillery.id];
  });
  await filter.getByRole("button", { name: "Select Artillery only" }).click();
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    const artillery = view.state.entities.find(
      (e: Entity) => e.owner === 0 && e.kind === "artillery",
    );
    if (artillery) artillery.health = 0;
    const redHq = view.state.entities.find(
      (e: Entity) => e.owner === 1 && e.kind === "headquarters",
    );
    if (redHq) redHq.health = 0;
    window.__BAC__!.advance(1);
  });
  await expect(page.locator("#result-screen")).toBeVisible();
  await page.getByRole("button", { name: "Play again" }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await expect(filter).toBeHidden();
});
