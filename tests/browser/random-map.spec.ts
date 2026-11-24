import { expect, test, type Page } from "@playwright/test";
import { restartFromPause } from "./match-controls";

function attachErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  return errors;
}

function menuControls(page: Page) {
  return {
    battlefield: page.getByRole("combobox", {
      name: "Battlefield",
      exact: true,
    }),
    seedRow: page.locator("#battlefield-seed-row"),
    seedInput: page.locator("#battlefield-seed"),
    newSeedButton: page.getByRole("button", {
      name: "New seed",
      exact: true,
    }),
    start: page.getByRole("button", { name: /^Start skirmish/ }),
    pause: page.getByRole("button", { name: /^Pause/ }),
    canvas: page.locator("#game canvas"),
  };
}

function snapshotMap(page: Page) {
  return page.evaluate(() => {
    const { state } = window.__BAC__!.snapshot();
    return {
      id: state.map.id ?? "verdant-divide",
      generatorVersion: state.map.generatorVersion,
      width: state.map.width,
      height: state.map.height,
      seed: state.seed,
      terrain: state.map.terrain.join(""),
      exploredCount: state.explored[0].filter((t) => t === 1).length,
      totalTiles: state.map.terrain.length,
    };
  });
}

test("initializes Randomly Generated Map with URL seed and Fog of War, and preserves the exact layout on restart", async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.goto("/?seed=424242");
  const { battlefield, seedRow, seedInput, start, pause, canvas } =
    menuControls(page);

  // Seed input stays hidden while Verdant Divide is selected.
  await expect(battlefield).toHaveValue("verdant-divide");
  await expect(seedRow).toBeHidden();

  // Select Randomly Generated Map from the dropdown.
  await battlefield.selectOption({ label: "Randomly Generated Map" });
  await expect(battlefield).toHaveValue("random");
  await expect(seedRow).toBeVisible();
  await expect(seedInput).toHaveValue("424242");

  await start.click();
  await expect.poll(async () => (await snapshotMap(page)).id).toBe("random");
  const firstRun = await snapshotMap(page);
  expect(firstRun.generatorVersion).toBe(1);
  expect(firstRun.width).toBe(72);
  expect(firstRun.height).toBe(48);
  expect(firstRun.seed).toBe(424242);
  // Fog of war is active on the generated map.
  expect(firstRun.exploredCount).toBeGreaterThan(0);
  expect(firstRun.exploredCount).toBeLessThan(firstRun.totalTiles / 4);

  await expect(page.locator("#map-name")).toHaveText("RANDOMLY GENERATED MAP");
  await expect(page.locator("#map-details")).toHaveText(
    "72 × 48 · SEED 424242 · FOG OF WAR",
  );
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await expect(canvas).toBeVisible();

  // Restart keeps both the random map and the exact same seed/terrain.
  await pause.click();
  await restartFromPause(page);
  await expect(page.locator("#paused-banner")).toBeHidden();
  const afterRestart = await snapshotMap(page);
  expect(afterRestart.id).toBe("random");
  expect(afterRestart.seed).toBe(424242);
  expect(afterRestart.terrain).toBe(firstRun.terrain);
  expect(afterRestart.exploredCount).toBeGreaterThan(0);
  expect(afterRestart.exploredCount).toBeLessThan(afterRestart.totalTiles / 4);
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  expect(errors).toEqual([]);
});

test("rolls a new seed from the main menu and generates a different layout for a second seed", async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.goto("/?seed=424242");
  const { battlefield, seedRow, seedInput, newSeedButton, start, pause } =
    menuControls(page);

  await battlefield.selectOption({ label: "Randomly Generated Map" });
  await start.click();
  await expect.poll(async () => (await snapshotMap(page)).id).toBe("random");
  const firstRun = await snapshotMap(page);
  expect(firstRun.seed).toBe(424242);
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  // Return to Main menu: random map and previous seed remain selected.
  await pause.click();
  await page.getByRole("button", { name: "Main menu", exact: true }).click();
  await expect(battlefield).toHaveValue("random");
  await expect(seedRow).toBeVisible();
  await expect(seedInput).toHaveValue("424242");

  // New seed button updates the seed input cleanly.
  await newSeedButton.click();
  const rolledValue = await seedInput.inputValue();
  expect(rolledValue).toMatch(/^\d{6}$/);

  // Explicit seed replay works for a second known seed and produces a different layout.
  await seedInput.fill("777777");
  await start.click();
  await expect.poll(async () => (await snapshotMap(page)).seed).toBe(777777);
  const secondRun = await snapshotMap(page);
  expect(secondRun.id).toBe("random");
  expect(secondRun.generatorVersion).toBe(1);
  expect(secondRun.terrain).not.toBe(firstRun.terrain);
  expect(secondRun.exploredCount).toBeGreaterThan(0);
  expect(secondRun.exploredCount).toBeLessThan(secondRun.totalTiles / 4);
  await expect(page.locator("#map-details")).toHaveText(
    "72 × 48 · SEED 777777 · FOG OF WAR",
  );
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  expect(errors).toEqual([]);
});

test("switches back from Randomly Generated Map to Verdant Divide cleanly", async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.goto("/?seed=424242");
  const { battlefield, seedRow, start, pause } = menuControls(page);

  await battlefield.selectOption({ label: "Randomly Generated Map" });
  await start.click();
  await expect.poll(async () => (await snapshotMap(page)).id).toBe("random");
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  // Switch back to Verdant Divide cleanly and confirm seed row hides again.
  await pause.click();
  await page.getByRole("button", { name: "Main menu", exact: true }).click();
  await battlefield.selectOption({ label: "Verdant Divide" });
  await expect(seedRow).toBeHidden();
  await start.click();
  await expect
    .poll(async () => (await snapshotMap(page)).id)
    .toBe("verdant-divide");
  await expect(page.locator("#map-name")).toHaveText("VERDANT DIVIDE");
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  expect(errors).toEqual([]);
});
