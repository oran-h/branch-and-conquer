import { expect, test, type Page } from "@playwright/test";
import { DOUBLE_CLICK_MS } from "../../apps/web/src/input/double-click";

async function tilePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([tx, ty]) => {
      const game = window.__BAC__!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!;
      const b = s.entities.find((e) => e.id === 3)!;
      const pa = game.screenPoint(1)!,
        pb = game.screenPoint(3)!;
      const sx = (pb.x - pa.x) / (b.x - a.x),
        sy = (pb.y - pa.y) / (b.y - a.y);
      return {
        x: pa.x + ((tx! + 0.5) * 1000 - a.x) * sx,
        y: pa.y + ((ty! + 0.5) * 1000 - a.y) * sy,
      };
    },
    [tileX, tileY],
  );
}

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

/**
 * The open tile nearest a point on the minimap (as fractions of its size),
 * with open ground all around and no crystals or units nearby, so a click on
 * its centre is a legal rally point whatever the terrain beside it (#331).
 */
async function openTileNear(
  page: Page,
  near: { x: number; y: number },
  minTileX: number,
) {
  return page.evaluate(
    ({ near, minTileX }) => {
      const s = window.__BAC__!.snapshot().state;
      const { width, height, terrain, deposits } = s.map;
      const open = (x: number, y: number) =>
        x >= 0 &&
        y >= 0 &&
        x < width &&
        y < height &&
        terrain[y * width + x] === 0;
      const cx = near.x * width,
        cy = near.y * height;
      let best: { x: number; y: number } | null = null,
        bestDistance = Infinity;
      for (let y = 1; y < height - 1; y++)
        for (let x = Math.max(1, minTileX); x < width - 1; x++) {
          let clear = true;
          for (let dy = -1; dy <= 1 && clear; dy++)
            for (let dx = -1; dx <= 1 && clear; dx++)
              clear = open(x + dx, y + dy);
          const centre = { x: (x + 0.5) * 1000, y: (y + 0.5) * 1000 };
          const near2 = (p: { x: number; y: number }) =>
            Math.hypot(p.x - centre.x, p.y - centre.y) < 2500;
          if (!clear || deposits.some(near2) || s.entities.some(near2))
            continue;
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
          if (d < bestDistance) [best, bestDistance] = [{ x, y }, d];
        }
      return { tile: best!, width, height };
    },
    { near, minTileX },
  );
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#start-screen")).toBeHidden();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.waitForFunction(
    () => window.__BAC__!.viewDrawn(),
    {},
    { timeout: 5000 },
  );
});

test("minimap right-click orders units, sets HQ rally, and cancels targeting without moving camera", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.getByRole("button", { name: /Select combat units/ }).click();
  const hqBefore = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);

  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    button: "right",
    position: { x: box.width * 0.72, y: box.height * 0.45 },
  });

  await expect
    .poll(async () => {
      const s = await state(page);
      const u = s.entities.find((e) => e.id === 3)!;
      return u.order.type === "move" ? u.order.destination.x : 0;
    })
    .toBeGreaterThan(22_000);

  // Camera stayed anchored over the base while units marched east.
  const hqAfter = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  expect(
    Math.hypot(hqAfter.x - hqBefore.x, hqAfter.y - hqBefore.y),
  ).toBeLessThan(4);

  // Minimap right-click while HQ is selected sets rally without moving camera,
  // and right-clicking minimap while targeting cancels targeting cleanly.
  // The rally lands on the tile drawn under the pointer: aim at the centre
  // of an open tile, measured inside the minimap's border (#331).
  const hqPt = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hqPt.x, hqPt.y);
  const { tile, width, height } = await openTileNear(
    page,
    { x: 0.45, y: 0.6 },
    16,
  );
  // The drawing's size: the bounding rectangle less the computed border,
  // since clientWidth/clientHeight round the minimap's fractional height.
  const drawing = await minimap.evaluate((c) => {
    const r = c.getBoundingClientRect(),
      css = getComputedStyle(c);
    return {
      width:
        r.width -
        parseFloat(css.borderLeftWidth) -
        parseFloat(css.borderRightWidth),
      height:
        r.height -
        parseFloat(css.borderTopWidth) -
        parseFloat(css.borderBottomWidth),
    };
  });
  // Playwright's position is measured from the padding box, which is the
  // minimap's content box: it has a border but no padding.
  await minimap.click({
    button: "right",
    position: {
      x: ((tile.x + 0.5) / width) * drawing.width,
      y: ((tile.y + 0.5) / height) * drawing.height,
    },
  });
  await expect
    .poll(async () => {
      const s = await state(page);
      const rally = s.entities.find((e) => e.id === 1)!.rally;
      return { x: Math.floor(rally.x / 1000), y: Math.floor(rally.y / 1000) };
    })
    .toEqual(tile);

  // Near the minimap's edges, a click just inside a tile still lands on it.
  // Measured from the border box, these were about a third of a tile off,
  // toward the centre of the minimap. Measured with the rounded
  // clientHeight, the bottom rows were still up to about 0.13 of a tile too
  // high, so one click is just inside a tile near the bottom edge. The
  // pointer events carry exact fractional positions, which mouse clicks
  // would round.
  for (const [near, inside] of [
    [{ x: 0.92, y: 0.85 }, 0.12],
    [{ x: 0.08, y: 0.15 }, 0.88],
    [{ x: 0.5, y: 0.97 }, 0.06],
  ] as const) {
    const edge = await openTileNear(page, near, 1);
    await minimap.evaluate(
      (c, at) => {
        const r = c.getBoundingClientRect(),
          css = getComputedStyle(c);
        const left = parseFloat(css.borderLeftWidth),
          top = parseFloat(css.borderTopWidth);
        const width = r.width - left - parseFloat(css.borderRightWidth),
          height = r.height - top - parseFloat(css.borderBottomWidth);
        c.dispatchEvent(
          new PointerEvent("pointerdown", {
            button: 2,
            bubbles: true,
            clientX: r.left + left + at.x * width,
            clientY: r.top + top + at.y * height,
          }),
        );
      },
      {
        x: (edge.tile.x + inside) / width,
        y: (edge.tile.y + inside) / height,
      },
    );
    await expect
      .poll(async () => {
        const s = await state(page);
        const rally = s.entities.find((e) => e.id === 1)!.rally;
        return {
          x: Math.floor(rally.x / 1000),
          y: Math.floor(rally.y / 1000),
        };
      })
      .toEqual(edge.tile);
  }

  await page.locator("#production-group-toggle-buildings").click();
  const buildBtn = page.getByRole("button", { name: /Build Turret/ });
  await buildBtn.click();
  await expect(buildBtn).toHaveAttribute("aria-pressed", "true");
  await minimap.click({
    button: "right",
    position: { x: box.width * 0.6, y: box.height * 0.3 },
  });
  await expect(buildBtn).toHaveAttribute("aria-pressed", "false");

  expect(errors).toEqual([]);
});

test("Shift+right-click queues waypoints, double-click selects visible units of the same type, and manual documents controls", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // Double-click friendly Sentinel selects all 3 visible Sentinels, excluding Harvester/HQ
  const sentinelPt = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  const second = await page.evaluate(() => window.__BAC__!.screenPoint(4)!);
  await page.mouse.click(sentinelPt.x, sentinelPt.y);
  await page.mouse.click(second.x, second.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([4]);
  await page.mouse.dblclick(sentinelPt.x, sentinelPt.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([3, 4, 5]);

  // Shift+double-click Harvester adds it to the existing Sentinel selection
  const harvesterPt = await page.evaluate(() =>
    window.__BAC__!.screenPoint(2)!,
  );
  await page.keyboard.down("Shift");
  await page.mouse.dblclick(harvesterPt.x, harvesterPt.y);
  await page.keyboard.up("Shift");
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([3, 4, 5, 2]);

  // Select Sentinel #3 individually and queue a 2-leg path with Shift + right-click
  await page.keyboard.press("Escape");
  const s3Start = await page.evaluate(() => {
    const s = window.__BAC__!.snapshot().state;
    const u = s.entities.find((e) => e.id === 3)!;
    return {
      screen: window.__BAC__!.screenPoint(3)!,
      tx: Math.floor(u.x / 1000),
      ty: Math.floor(u.y / 1000),
    };
  });
  await page.mouse.click(s3Start.screen.x, s3Start.screen.y);

  const targetTileX = s3Start.tx + 2;
  const targetTileY = s3Start.ty + 2;
  const leg1 = await tilePoint(page, s3Start.tx + 2, s3Start.ty);
  const leg2 = await tilePoint(page, targetTileX, targetTileY);
  await page.mouse.click(leg1.x, leg1.y, { button: "right" });
  await page.keyboard.down("Shift");
  await page.mouse.click(leg2.x, leg2.y, { button: "right" });
  await page.keyboard.up("Shift");

  await expect
    .poll(async () => {
      const u = (await state(page)).entities.find((e) => e.id === 3)!;
      return (u.waypoints ?? []).length;
    })
    .toBe(1);

  // Advance simulation and verify it clears leg 1 and reaches leg 2
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(450));
  const arrived = (await state(page)).entities.find((e) => e.id === 3)!;
  expect(arrived.order.type).toBe("idle");
  expect(arrived.waypoints ?? []).toEqual([]);
  expect(
    Math.hypot(
      arrived.x - (targetTileX * 1000 + 500),
      arrived.y - (targetTileY * 1000 + 500),
    ),
  ).toBeLessThan(350);

  // Field manual documents all new controls without losing Artillery/Sell
  await page.getByRole("button", { name: /^Resume/ }).click();
  await page.getByRole("button", { name: "How to play" }).click();
  const help = page.locator("#help-dialog");
  await expect(help).toContainText("Artillery");
  await expect(help).toContainText("Sell");
  await expect(help).toContainText("Double-click unit");
  await expect(help).toContainText("Shift + right click ground");
  await expect(help).toContainText("Right click minimap");
  expect(errors).toEqual([]);
});

test("a move order interrupts double-click selection", async ({ page }) => {
  const sentinelPt = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(sentinelPt.x, sentinelPt.y);
  await page.mouse.click(sentinelPt.x + 12, sentinelPt.y + 5, {
    button: "right",
  });
  await page.mouse.click(sentinelPt.x, sentinelPt.y);
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().selected),
  ).toEqual([3]);
});

/**
 * Runs `gesture` and checks the resulting selection, but only counts a run in
 * which the whole gesture took less than the double-click window. On a slow
 * runner a run that took longer is repeated, so the assertion cannot pass just
 * because the window had already closed (#527). The measured span includes the
 * test's own round trips, so it is an upper bound on the time between clicks.
 */
async function expectSelectionWithinDoubleClickWindow(
  page: Page,
  gesture: () => Promise<void>,
  expected: number[],
): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const started = await page.evaluate(() => performance.now());
    await gesture();
    const selected = await page.evaluate(
      () => window.__BAC__!.snapshot().selected,
    );
    const elapsed = (await page.evaluate(() => performance.now())) - started;
    if (elapsed < DOUBLE_CLICK_MS) {
      expect(selected).toEqual(expected);
      return;
    }
    await page.keyboard.press("Escape");
  }
  throw new Error(
    `The gesture never finished inside ${DOUBLE_CLICK_MS} ms in 5 attempts; the double-click window was not exercised.`,
  );
}

test("Escape ends double-click selection: click, Escape, click selects one unit (#527)", async ({
  page,
}) => {
  const sentinelPt = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await expectSelectionWithinDoubleClickWindow(page, async () => {
    await page.mouse.click(sentinelPt.x, sentinelPt.y);
    await page.keyboard.press("Escape");
    await page.mouse.click(sentinelPt.x, sentinelPt.y);
  }, [3]);
});

test("Escape then recalling a one-unit control group does not complete a double-click (#527)", async ({
  page,
}) => {
  const sentinelPt = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(sentinelPt.x, sentinelPt.y);
  await page.keyboard.press("Shift+Digit1");
  // Clear the setup click too, so it cannot pair with the gesture's first click.
  await page.keyboard.press("Escape");
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([]);
  await expectSelectionWithinDoubleClickWindow(page, async () => {
    await page.mouse.click(sentinelPt.x, sentinelPt.y);
    await page.keyboard.press("Escape");
    // The recalled selection has the same content as after the first click.
    await page.keyboard.press("Digit1");
    await page.mouse.click(sentinelPt.x, sentinelPt.y);
  }, [3]);
});
