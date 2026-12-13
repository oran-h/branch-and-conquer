import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import type { spawnEntity as SpawnEntity } from "../../packages/simulation/src/entities";
import type { view as View } from "../../apps/web/src/game/session";

test("Pontoon build action stays visible in the compact command row (#684)", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();
  const simulation =
    "/@fs/" +
    resolve("packages/simulation/src/entities.ts").replaceAll("\\", "/");
  const id = await page.evaluate(async (path) => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const { spawnEntity }: { spawnEntity: typeof SpawnEntity } = await import(
      /* @vite-ignore */ path
    );
    return spawnEntity(view.state, "pontoon-bridgelayer", 0, {
      x: 12500,
      y: 33500,
    }).id;
  }, simulation);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const builder = await page.evaluate(
    (entityId) => window.__BAC__!.screenPoint(entityId)!,
    id,
  );
  await page.mouse.click(builder.x, builder.y);
  await page.locator("#more-orders-toggle").click();
  const build = page.locator("#build-pontoon");
  await expect(build).toBeVisible();
  const bounds = await build.boundingBox();
  const row = await page
    .locator("#more-orders-panel:has(#build-pontoon)")
    .boundingBox();
  expect(bounds).not.toBeNull();
  expect(row).not.toBeNull();
  expect(bounds!.y).toBeGreaterThanOrEqual(row!.y);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(row!.y + row!.height);
});

test("Pontoon Bridgelayer deploys, carries infantry, and collapses after damage (#684)", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  // Select headquarters and expand Vehicles & Siege to train a Pontoon Bridgelayer
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await page.getByRole("button", { name: /Vehicles & Siege/ }).click();
  const produceBtn = page.getByRole("button", {
    name: /Pontoon Bridgelayer/,
  });
  await expect(produceBtn).toBeVisible();
  await produceBtn.click();
  await expect(page.locator("#queue-count")).toHaveText("1 / 5");

  // Wait for the Bridgelayer to finish training, then select it
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          window.__BAC__!.advance(100);
          return window
            .__BAC__!.snapshot()
            .state.entities.some(
              (e) => e.owner === 0 && e.kind === "pontoon-bridgelayer",
            );
        }),
      { timeout: 60000 },
    )
    .toBe(true);

  const builderPoint = await page.evaluate(() => {
    const { state } = window.__BAC__!.snapshot();
    const b = state.entities.find(
      (e) => e.owner === 0 && e.kind === "pontoon-bridgelayer",
    )!;
    return window.__BAC__!.screenPoint(b.id)!;
  });
  await page.mouse.click(builderPoint.x, builderPoint.y);
  await page.locator("#more-orders-toggle").click();

  const buildBtn = page.locator("#build-pontoon");
  await expect(buildBtn).toBeVisible();
  await expect(buildBtn).toHaveAttribute("aria-pressed", "false");
  await buildBtn.click();
  await expect(buildBtn).toHaveAttribute("aria-pressed", "true");

  // Escape exits placement mode cleanly
  await page.keyboard.press("Escape");
  await expect(buildBtn).toHaveAttribute("aria-pressed", "false");

  // Keep the native placement and crossing interactions, but start beside the
  // canal instead of spending the browser budget on a long map traversal.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const builder = view.state.entities.find(
      (entity) => entity.owner === 0 && entity.kind === "pontoon-bridgelayer",
    )!;
    builder.x = 7500;
    builder.y = 19500;
    for (let y = 14; y <= 20; y++)
      for (let x = 5; x <= 9; x++)
        view.state.explored[0]![y * view.state.map.width + x] = 1;
  });

  // The NW canal on Verdant Divide is two tiles wide. Move the engineer to
  // its near bank so the entire crossing is explored before placing it.
  await page.getByRole("button", { name: "Fit map" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  // At 1366 px the event feed covers this tile in fit-map view. Center it
  // through the native minimap before issuing the battlefield order.
  const bankMinimap = await page.locator("#minimap").boundingBox();
  expect(bankMinimap).not.toBeNull();
  await page.mouse.dblclick(
    bankMinimap!.x + (bankMinimap!.width * 7.5) / 72,
    bankMinimap!.y + (bankMinimap!.height * 19.5) / 48,
  );
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const bank = await page.evaluate(() => window.__BAC__!.screenTile(7, 19));
  expect(
    await page.evaluate(
      ([x, y]) => !!document.elementFromPoint(x, y)?.closest("#game"),
      [bank.x, bank.y] as const,
    ),
  ).toBe(true);
  await page.mouse.click(bank.x, bank.y, { button: "right" });
  await expect
    .poll(
      async () => {
        return page.evaluate(() => {
          window.__BAC__!.advance(100);
          const state = window.__BAC__!.snapshot().state;
          return state.explored[0][16 * state.map.width + 7] === 1;
        });
      },
      { timeout: 60000 },
    )
    .toBe(true);

  await buildBtn.click();
  const invalid = await page.evaluate(() => window.__BAC__!.screenTile(7, 19));
  await page.mouse.move(invalid.x, invalid.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.pontoonAim()?.plan.ok))
    .toBe(false);
  await page.mouse.click(invalid.x, invalid.y);
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().state.pontoons ?? []),
  ).toHaveLength(0);
  // A refused command may leave targeting; re-enter for a valid placement.
  if ((await buildBtn.getAttribute("aria-pressed")) === "false")
    await buildBtn.click();
  await expect(buildBtn).toHaveAttribute("aria-pressed", "true");

  // The top canal row falls beneath the event-history overlay at 1366px;
  // the lower water row is directly clickable at both supported sizes.
  const site = await page.evaluate(() => window.__BAC__!.screenTile(7, 17));
  await page.mouse.move(site.x, site.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.pontoonAim()?.plan.ok))
    .toBe(true);
  await page.mouse.click(site.x, site.y);
  await expect(buildBtn).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          window.__BAC__!.advance(10);
          return window.__BAC__!.snapshot().state.pontoons?.[0]?.status;
        }),
      { timeout: 60000 },
    )
    .toBe("building");
  const started = await page.evaluate(
    () => window.__BAC__!.snapshot().state.pontoons![0]!.progress,
  );
  expect(started).toBeLessThan(100);
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          window.__BAC__!.advance(100);
          return window.__BAC__!.snapshot().state.pontoons?.[0]?.status;
        }),
      { timeout: 60000 },
    )
    .toBe("active");

  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const soldier = view.state.entities.find(
      (entity) => entity.owner === 0 && entity.kind === "soldier",
    )!;
    soldier.x = 7500;
    soldier.y = 19500;
  });

  // Deployment itself sends the engineer away from the one-tile entrance.
  // The following crossing must work without a player moving the builder.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          window.__BAC__!.advance(20);
          const builder = window
            .__BAC__!.snapshot()
            .state.entities.find(
              (e) => e.kind === "pontoon-bridgelayer" && e.owner === 0,
            );
          return (
            builder != null &&
            Math.hypot(builder.x - 7500, builder.y - 18500) > 1200
          );
        }),
      { timeout: 60000 },
    )
    .toBe(true);

  // The native minimap centers and zooms the canal without changing the
  // selection. March the starting infantry over the newly active span.
  const minimap = await page.locator("#minimap").boundingBox();
  expect(minimap).not.toBeNull();
  await page.mouse.dblclick(
    minimap!.x + (minimap!.width * 7.5) / 72,
    minimap!.y + (minimap!.height * 16.5) / 48,
  );
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.getByRole("button", { name: /^Select combat units/ }).click();
  const soldiers = await page.evaluate(() => {
    const { state, selected } = window.__BAC__!.snapshot();
    return state.entities
      .filter((e) => selected.includes(e.id) && e.kind === "soldier")
      .map((e) => e.id);
  });
  expect(soldiers.length).toBeGreaterThan(0);
  const nearBank = await page.evaluate(() => window.__BAC__!.screenTile(7, 19));
  await page.mouse.click(nearBank.x, nearBank.y, { button: "right" });
  await expect
    .poll(
      () =>
        page.evaluate((ids) => {
          window.__BAC__!.advance(30);
          return window
            .__BAC__!.snapshot()
            .state.entities.some(
              (e) =>
                ids.includes(e.id) &&
                e.health > 0 &&
                Math.abs(e.x - 7500) < 1800 &&
                Math.abs(e.y - 19500) < 1800,
            );
        }, soldiers),
      { timeout: 60000 },
    )
    .toBe(true);

  // Formation slots spread the group around a one-tile crossing. Select one
  // soldier through the battlefield before ordering a precise span waypoint.
  const soloPoint = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    soldiers[0]!,
  );
  await page.mouse.click(soloPoint.x, soloPoint.y);
  const crossers = await page.evaluate(
    (ids) =>
      window.__BAC__!.snapshot().selected.filter((id) => ids.includes(id)),
    soldiers,
  );
  expect(crossers).toHaveLength(1);
  // The permanent road bridge is also nearby. This waypoint proves that the
  // selected soldier uses the new Pontoon rather than the older road bridge.
  const pontoonTile = await page.evaluate(() =>
    window.__BAC__!.screenTile(7, 17),
  );
  await page.mouse.click(pontoonTile.x, pontoonTile.y, { button: "right" });
  await expect
    .poll(
      () =>
        page.evaluate((ids) => {
          window.__BAC__!.advance(10);
          return window
            .__BAC__!.snapshot()
            .state.entities.some(
              (e) =>
                ids.includes(e.id) &&
                e.health > 0 &&
                Math.floor(e.x / 1000) === 7 &&
                [16, 17].includes(Math.floor(e.y / 1000)),
            );
        }, crossers),
      { timeout: 60000 },
    )
    .toBe(true);
  const farBank = await page.evaluate(() => window.__BAC__!.screenTile(7, 15));
  await page.mouse.click(farBank.x, farBank.y, { button: "right" });
  // The preceding assertion already observed this soldier on the new span.
  await expect
    .poll(
      async () => {
        const positions = await page.evaluate((ids) => {
          window.__BAC__!.advance(10);
          return window
            .__BAC__!.snapshot()
            .state.entities.filter((e) => ids.includes(e.id) && e.health > 0)
            .map((e) => ({ x: e.x, y: e.y }));
        }, crossers);
        return positions.some((e) => e.y < 16000);
      },
      { timeout: 60000 },
    )
    .toBe(true);

  // Return via the actual span, then collapse it while a soldier is on one
  // of its tiles. Read and damage in one browser task so no live tick moves
  // the occupant between the assertion and the collapse.
  const returnSpan = await page.evaluate(() =>
    window.__BAC__!.screenTile(7, 17),
  );
  await page.mouse.click(returnSpan.x, returnSpan.y, { button: "right" });
  const collapseHandle = await page.waitForFunction(
    (soldierIds) => {
      window.__BAC__!.advance(5);
      const before = window.__BAC__!.snapshot().state;
      const pontoon = before.pontoons?.[0];
      if (!pontoon) return false;
      const occupants = before.entities
        .filter(
          (entity) =>
            soldierIds.includes(entity.id) &&
            entity.health > 0 &&
            pontoon.tiles.some(
              (tile) =>
                tile.tileX === Math.floor(entity.x / 1000) &&
                tile.tileY === Math.floor(entity.y / 1000),
            ),
        )
        .map((entity) => entity.id);
      if (!occupants.length) return false;
      window.__BAC__!.damagePontoonForTest(pontoon.id, 50);
      const partialHealth =
        window.__BAC__!.snapshot().state.pontoons![0]!.health;
      window.__BAC__!.damagePontoonForTest(pontoon.id, pontoon.health - 50);
      return {
        health: pontoon.health,
        version: before.pontoonVersion ?? 0,
        occupants,
        partialHealth,
        collapsed: window.__BAC__!.snapshot().state,
      };
    },
    crossers,
    { timeout: 60000 },
  );
  const outcome = await collapseHandle.jsonValue();
  if (!outcome) throw new Error("No soldier occupied the pontoon span.");
  const { health, version, occupants, partialHealth, collapsed } = outcome;
  expect(occupants.length).toBeGreaterThan(0);
  expect(partialHealth).toBe(health - 50);
  expect(collapsed.pontoons).toHaveLength(0);
  expect(collapsed.pontoonVersion).toBe(version + 1);
  expect(
    collapsed.events.some((event) => event.type === "pontoon-destroyed"),
  ).toBe(true);
  for (const id of occupants)
    expect(
      collapsed.entities.find((entity) => entity.id === id)?.health,
    ).toBeLessThanOrEqual(0);
});
