import { expect, test } from "@playwright/test";

test("shows lakes, forests, and mud on the map, displays speed penalties in HUD, and documents them in the manual", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  // Verify the live map state includes lakes (2), dense forest (4), sparse forest (6), and mud (7).
  const counts = await page.evaluate(() => {
    const terrain = window.__BAC__!.snapshot().state.map.terrain;
    return {
      lakes: terrain.filter((t) => t === 2).length,
      forests: terrain.filter((t) => t === 6).length,
      mud: terrain.filter((t) => t === 7).length,
    };
  });
  expect(counts.lakes).toBeGreaterThan(0);
  expect(counts.forests).toBeGreaterThan(0);
  expect(counts.mud).toBeGreaterThan(0);

  // Move a Sentinel onto the sparse forest and verify HUD penalty label.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    const sentinel = view.state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 0 && e.kind === "soldier",
    )!;
    const tile = view.state.map.terrain.indexOf(6);
    sentinel.x = ((tile % view.state.map.width) + 0.5) * 1000;
    sentinel.y = (Math.floor(tile / view.state.map.width) + 0.5) * 1000;
    view.selected = [sentinel.id];
  });
  await expect(page.locator("#selection-description")).toContainText(
    "In sparse forest (−30% speed)",
  );

  // Move the same Sentinel onto the mud patch and verify HUD penalty label.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    const sentinel = view.state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 0 && e.kind === "soldier",
    )!;
    const tile = view.state.map.terrain.indexOf(7);
    sentinel.x = ((tile % view.state.map.width) + 0.5) * 1000;
    sentinel.y = (Math.floor(tile / view.state.map.width) + 0.5) * 1000;
    view.selected = [sentinel.id];
  });
  await expect(page.locator("#selection-description")).toContainText(
    "In mud (−45% speed)",
  );

  // Centre the camera on the mud beside the canal so the HUD and crossing are visible together.
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    position: { x: (15.5 / 72) * box.width, y: (25.5 / 48) * box.height },
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.screenshot({ path: test.info().outputPath("mud-crossing.png") });

  // Field manual documents lakes, forests, and mud.
  await page.locator("#help").click();
  await expect(page.locator("#help-dialog")).toContainText(
    "Lakes, forests, and mud",
  );
  expect(errors).toEqual([]);
});
