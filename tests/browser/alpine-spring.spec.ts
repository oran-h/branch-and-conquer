import { expect, test, type Page } from "@playwright/test";
import { TILE, type Point } from "../../packages/shared/src";
import { restartFromPause } from "./match-controls";
import { selectBattlefield } from "./menu-helpers";

async function startAlpine(page: Page, keyboard = false): Promise<void> {
  await page.goto("/");
  if (keyboard) {
    await page.locator("#change-map").click();
    await expect(page.locator("#map-select-dialog .map-card-name")).toHaveText([
      "Verdant Divide",
      "Copper Spring",
      "Alpine Spring",
      "Randomly Generated Map",
    ]);
    await page
      .locator('#map-select-dialog button[data-battlefield="alpine-spring"]')
      .click();
    await expect(page.locator("#selected-map-name")).toHaveText(
      "Alpine Spring",
    );
  } else await selectBattlefield(page, "alpine-spring");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#map-name")).toHaveText("ALPINE SPRING");
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
}

async function battlefieldPoint(page: Page, point: Point): Promise<Point> {
  return page.evaluate(({ x, y }) => {
    const game = window.__BAC__!;
    const headquarters = game
      .snapshot()
      .state.entities.filter((entity) => entity.kind === "headquarters");
    const [a, b] = headquarters;
    const near = game.screenPoint(a!.id)!;
    const far = game.screenPoint(b!.id)!;
    const scale = (far.x - near.x) / (b!.x - a!.x);
    return {
      x: near.x + (x - a!.x) * scale,
      y: near.y + (y - a!.y) * scale,
    };
  }, point);
}

test("selects Alpine Spring, restarts it and can switch back to Verdant Divide", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await startAlpine(page, true);
  const alpine = await page.evaluate(() => {
    const { map } = window.__BAC__!.snapshot().state;
    return {
      id: map.id,
      waterTiles: map.terrain.filter((tile) => tile === 2).length,
      stations: map.cableCar?.stations.length,
    };
  });
  expect(alpine).toEqual({
    id: "alpine-spring",
    waterTiles: expect.any(Number),
    stations: 2,
  });
  expect(alpine.waterTiles).toBeGreaterThan(50);

  await page.getByRole("button", { name: /^Pause/ }).click();
  await restartFromPause(page);
  await expect(page.locator("#paused-banner")).toBeHidden();
  await expect(page.locator("#map-name")).toHaveText("ALPINE SPRING");
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().state.map.id))
    .toBe("alpine-spring");

  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Main menu", exact: true }).click();
  await selectBattlefield(page, "verdant-divide");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#map-name")).toHaveText("VERDANT DIVIDE");
  const normal = await page.evaluate(
    () => window.__BAC__!.snapshot().state.map,
  );
  expect(normal).toMatchObject({ width: 72, height: 48 });
  expect(normal.cableCar).toBeUndefined();
  expect(errors).toEqual([]);
});

test("boards Alpine Spring infantry from the real battlefield and unloads across the lake", async ({
  page,
}, testInfo) => {
  await startAlpine(page);
  const stations = await page.evaluate(
    () => window.__BAC__!.snapshot().state.map.cableCar!.stations,
  );
  const firstId = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find(
          (entity) => entity.owner === 0 && entity.kind === "soldier",
        )!.id,
  );
  const first = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    firstId,
  );
  await page.mouse.click(first.x, first.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([firstId]);

  await page.getByRole("button", { name: "Fit map" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const entry = await battlefieldPoint(page, stations[0]);
  await page.mouse.click(entry.x, entry.y, { button: "right" });

  await page.getByRole("button", { name: /^Pause/ }).click();
  const aboard = await page.evaluate((id) => {
    const game = window.__BAC__!;
    for (let trial = 0; trial < 500; trial++) {
      game.advance(1);
      const { state } = game.snapshot();
      if (
        state.cableCar?.journey?.passengers.some((person) => person.id === id)
      ) {
        game.advance(30);
        return true;
      }
    }
    return false;
  }, firstId);
  expect(aboard).toBe(true);
  const captureBattlefield = (file: string) =>
    page.screenshot({
      path: testInfo.outputPath(file),
      style: "#paused-banner { visibility: hidden; }",
    });
  await page.screenshot({
    path: testInfo.outputPath("alpine-boarding-raw.png"),
  });
  await captureBattlefield("alpine-boarding.png");

  const travel = await page.evaluate(
    ({ firstId, tile }) => {
      const game = window.__BAC__!;
      for (let trial = 0; trial < 200; trial++) {
        game.advance(1);
        const { state } = game.snapshot();
        const person = state.entities.find((entity) => entity.id === firstId);
        if (!person) continue;
        const landing = state.map.cableCar!.stations[1];
        const x = Math.floor(person.x / tile);
        const y = Math.floor(person.y / tile);
        return {
          landingDistance: Math.hypot(
            person.x - landing.x,
            person.y - landing.y,
          ),
          terrain: state.map.terrain[y * state.map.width + x],
          order: person.order.type,
        };
      }
    },
    { firstId, tile: TILE },
  );
  expect(travel).toMatchObject({ terrain: 0, order: "idle" });
  expect(travel?.landingDistance).toBeLessThan(2 * TILE);
  await page.screenshot({
    path: testInfo.outputPath("alpine-landing-raw.png"),
  });
  await captureBattlefield("alpine-landing.png");
});
