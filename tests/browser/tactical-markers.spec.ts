import { expect, test } from "@playwright/test";
import { restartFromPause } from "./match-controls";

test("tactical markers can be placed, cancelled, removed and reset", async ({
  page,
}) => {
  test.setTimeout(90000);

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");

  const panel = page.locator("#tactical-marker-panel");
  const place = page.locator("#place-tactical-marker");
  const count = page.locator("#tactical-marker-count");

  await expect(panel).toBeHidden();

  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  await expect(panel).toBeVisible();
  await expect(count).toHaveText("0 / 5");

  // Select a friendly unit before placing a marker.
  const unit = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(unit.x, unit.y);

  const originalSelection = await page.evaluate(
    () => window.__BAC__!.snapshot().selected,
  );

  // Activate marker placement.
  await place.click();
  await expect(place).toHaveAttribute("aria-pressed", "true");

  const field = (await page.locator("#game canvas").boundingBox())!;
  const target = {
    x: field.x + field.width * 0.65,
    y: field.y + field.height * 0.43,
  };

  await page.mouse.click(target.x, target.y);

  await expect(count).toHaveText("1 / 5");
  await expect(place).toHaveAttribute("aria-pressed", "false");

  const remove = page.getByRole("button", {
    name: "Remove tactical marker 1",
  });
  await expect(remove).toBeVisible();

  // Placement must not change the current unit selection.
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().selected),
  ).toEqual(originalSelection);

  // Verify that the marker is also painted on the minimap.
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const path = "/src/game/tactical-markers.ts";
        const { tacticalMarkers } = await import(/* @vite-ignore */ path);

        const marker = tacticalMarkers.markers[0];
        if (!marker) return false;

        const canvas = document.querySelector<HTMLCanvasElement>("#minimap")!;
        const context = canvas.getContext("2d")!;
        const x = Math.round((marker.x * 4) / 1000);
        const y = Math.round((marker.y * 4) / 1000);

        // The marker is drawn using a yellow flag.
        for (let dy = -5; dy <= 5; dy++) {
          for (let dx = -5; dx <= 7; dx++) {
            const px = x + dx;
            const py = y + dy;
            if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height)
              continue;

            const data = context.getImageData(px, py, 1, 1).data;
            if (
              data[0]! > 225 &&
              data[1]! > 175 &&
              data[2]! > 65 &&
              data[2]! < 180
            )
              return true;
          }
        }
        return false;
      }),
    )
    .toBe(true);

  // Escape cancels placement but preserves existing markers.
  await place.click();
  await expect(place).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("Escape");

  await expect(place).toHaveAttribute("aria-pressed", "false");
  await expect(count).toHaveText("1 / 5");

  // Remove an individual marker.
  await remove.click();
  await expect(count).toHaveText("0 / 5");

  // Place another marker, then restart the match.
  await place.click();
  await page.mouse.click(target.x, target.y);
  await expect(count).toHaveText("1 / 5");

  await page.getByRole("button", { name: /^Pause/ }).click();
  await restartFromPause(page);

  await expect(count).toHaveText("0 / 5");
  await expect(place).toHaveAttribute("aria-pressed", "false");

  expect(errors).toEqual([]);
});

test("the last chosen targeting mode wins between markers, attack move and recon", async ({
  page,
}) => {
  test.setTimeout(120000);

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  const place = page.locator("#place-tactical-marker");
  const count = page.locator("#tactical-marker-count");
  const attack = page.locator("#attack-move");
  const recon = page.locator("#recon-drone");

  const field = (await page.locator("#game canvas").boundingBox())!;
  const destination = {
    x: field.x + field.width * 0.65,
    y: field.y + field.height * 0.43,
  };

  const orderOf = (id: number) =>
    page.evaluate(
      (unitId) =>
        window
          .__BAC__!.snapshot()
          .state.entities.find((entity) => entity.id === unitId)?.order.type,
      id,
    );

  // Marker -> Attack move: the attack-move order must win.
  const first = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(first.x, first.y);

  await place.click();
  await expect(place).toHaveAttribute("aria-pressed", "true");

  await attack.click();
  await expect(place).toHaveAttribute("aria-pressed", "false");
  await expect(attack).toHaveClass(/\bactive\b/);

  await page.mouse.click(destination.x, destination.y);

  await expect.poll(() => orderOf(3)).toBe("attack-move");
  await expect(count).toHaveText("0 / 5");

  // Attack move -> Marker: placing a flag must not order an idle unit.
  const second = await page.evaluate(() => window.__BAC__!.screenPoint(4)!);
  await page.mouse.click(second.x, second.y);

  const orderBefore = await orderOf(4);
  await expect(attack).toBeEnabled();
  await attack.click();
  await expect(attack).toHaveClass(/\bactive\b/);

  await place.click();
  await expect(attack).not.toHaveClass(/\bactive\b/);
  await expect(place).toHaveAttribute("aria-pressed", "true");

  await page.mouse.click(destination.x, destination.y);

  await expect(count).toHaveText("1 / 5");
  expect(await orderOf(4)).toBe(orderBefore);

  // Recon -> Marker: planning is cancelled without launching a drone.
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");

  await page.locator("#production-group-toggle-abilities").click();
  await expect(recon).toBeEnabled();
  await recon.click();
  await expect(recon).toHaveAttribute("aria-pressed", "true");

  await place.click();
  await expect(recon).toHaveAttribute("aria-pressed", "false");
  await expect(place).toHaveAttribute("aria-pressed", "true");

  await page.mouse.click(destination.x, destination.y);
  await expect(count).toHaveText("2 / 5");

  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().state.recons),
  ).toHaveLength(0);

  // Marker -> Recon: the click becomes a waypoint, not another flag.
  await place.click();
  await expect(place).toHaveAttribute("aria-pressed", "true");

  await recon.click();
  await expect(place).toHaveAttribute("aria-pressed", "false");
  await expect(recon).toHaveAttribute("aria-pressed", "true");

  await page.mouse.click(destination.x, destination.y);

  await expect(page.locator("#message")).toContainText("Click waypoint 2");
  await expect(count).toHaveText("2 / 5");

  await page.keyboard.press("Escape");
  await expect(recon).toHaveAttribute("aria-pressed", "false");

  expect(errors).toEqual([]);
});

test("flag buttons jump to the marker by mouse and keyboard", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const hqX = () => page.evaluate(() => window.__BAC__!.screenPoint(1)!.x);
  const selection = () =>
    page.evaluate(() => window.__BAC__!.snapshot().selected);
  const field = (await page.locator("#game canvas").boundingBox())!;
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  const selected = await selection();
  const place = page.getByRole("button", { name: "Place marker" });
  await place.click();
  await page.mouse.click(
    field.x + field.width * 0.8,
    field.y + field.height * 0.48,
  );
  await place.click();
  await page.mouse.click(
    field.x + field.width * 0.65,
    field.y + field.height * 0.48,
  );
  const flag = page.getByRole("button", { name: "Flag 1", exact: true });
  const secondFlag = page.getByRole("button", { name: "Flag 2", exact: true });
  await expect(secondFlag).toBeVisible();
  const zoom = await page.getByLabel("Zoom level").innerText();
  const before = await hqX();
  await flag.click();
  await expect.poll(hqX).toBeLessThan(before - 50);
  const jumped = await hqX();
  expect(await selection()).toEqual(selected);

  await page.keyboard.press("b");
  await expect.poll(hqX).toBeCloseTo(before, 0);
  await secondFlag.focus();
  await page.keyboard.press("Enter");
  await expect.poll(hqX).toBeLessThan(before - 50);
  const secondView = await hqX();
  expect(secondView).toBeGreaterThan(jumped + 50);
  await expect(page.getByLabel("Zoom level")).toHaveText(zoom);
  expect(await selection()).toEqual(selected);
  await page.screenshot({ path: test.info().outputPath("flag-jump.png") });

  await page.getByRole("button", { name: "Remove tactical marker 1" }).click();
  await expect(flag).toHaveCount(0);
  await expect(secondFlag).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Remove tactical marker 2" }),
  ).toBeVisible();
  await expect(page.locator("#tactical-marker-count")).toHaveText("1 / 5");
  await expect.poll(hqX).toBeCloseTo(secondView, 0);
  await page.keyboard.press("b");
  await expect.poll(hqX).toBeCloseTo(before, 0);
  await secondFlag.click();
  await expect.poll(hqX).toBeCloseTo(secondView, 0);

  // Placing a new flag reuses the lowest free slot (1) without renaming Flag 2.
  await page.keyboard.press("b");
  await expect.poll(hqX).toBeCloseTo(before, 0);
  await place.click();
  await page.mouse.click(
    field.x + field.width * 0.8,
    field.y + field.height * 0.48,
  );
  await expect(flag).toBeVisible();
  await expect(secondFlag).toBeVisible();
  await expect(page.locator("#tactical-marker-count")).toHaveText("2 / 5");
  await secondFlag.click();
  await expect.poll(hqX).toBeCloseTo(secondView, 0);
});
