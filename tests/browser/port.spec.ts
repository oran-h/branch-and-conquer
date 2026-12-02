import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { DEFINITIONS } from "../../packages/content/src/index";
import { TICKS_PER_SECOND } from "../../packages/shared/src/index";

type Entity = {
  id: number;
  kind: string;
  owner: number;
  x: number;
  y: number;
  construction: number;
  health: number;
};

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const advance = (page: Page, ticks: number) =>
  page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);
const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
const message = (page: Page) => page.locator("#message");

/** Test staging through the development session module, as other specs do. */
function stage(page: Page, change: string, arg: unknown = null) {
  return page.evaluate(
    async ([change, arg]) => {
      const path = "/src/game/session.ts";
      const session = await import(/* @vite-ignore */ path);
      return new Function("session", "arg", change)(session, arg);
    },
    [change, arg] as const,
  );
}

/** Screen position of a tile centre, from two known entity positions. */
async function tilePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([tx, ty]) => {
      const game = window.__BAC__!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!; // blue headquarters
      const b = s.entities.find((e) => e.id === 3)!; // a blue Sentinel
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

/** Captures the battlefield; the pause banner is hidden for the capture only. */
async function capture(page: Page, info: TestInfo, name: string) {
  const style = await page.addStyleTag({
    content: "#paused-banner { visibility: hidden; }",
  });
  await frames(page);
  await page.locator("#game").screenshot({ path: info.outputPath(name) });
  await style.evaluate((node) => (node as Element).remove());
}

test("build a Port on a river bank, train a Gunboat there, and it sails on the water", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  // The bank is far from home: credits to spare, and the ground explored (a
  // port may only be built where the player has already looked).
  await stage(
    page,
    `const s = session.view.state;
     s.players[0].credits = 5000;
     s.explored[0] = s.explored[0].map(() => 1);
     // Territory (#365): a Port needs connected territory, so blue holds the
     // land (not water or rock) as if its army had pushed to the river.
     s.territory.owner = s.territory.owner.map((o, i) =>
       s.map.terrain[i] === 1 || s.map.terrain[i] === 2 ? -1 : 0);`,
  );

  // The nearest bank, found from the map alone.
  const { width, height, terrain, entities } = await snapshot(page).then(
    (s) => ({
      width: s.map.width,
      height: s.map.height,
      terrain: s.map.terrain as number[],
      entities: s.entities as unknown as Entity[],
    }),
  );
  const hq = entities.find((e) => e.owner === 0 && e.kind === "headquarters")!;
  const home = { x: Math.floor(hq.x / 1000), y: Math.floor(hq.y / 1000) };
  const banks: { x: number; y: number; reach: number }[] = [];
  for (let i = 0; i < terrain.length; i++) {
    const x = i % width,
      y = Math.floor(i / width);
    if (terrain[i] !== 0) continue;
    const wet = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx, dy]) => {
      const neighborX = x + dx!;
      const neighborY = y + dy!;
      return (
        neighborX >= 0 &&
        neighborX < width &&
        neighborY >= 0 &&
        neighborY < height &&
        terrain[neighborY * width + neighborX] === 2
      );
    });
    if (wet) banks.push({ x, y, reach: Math.hypot(x - home.x, y - home.y) });
  }
  const site = banks
    .sort((a, b) => a.reach - b.reach)
    .find((b) => b.reach <= 24)!;
  expect(site, "a bank within 24 tiles of the headquarters").toBeTruthy();
  expect(
    banks.filter((b) => b.reach <= 8),
    "no bank within the Turret radius on this map",
  ).toHaveLength(0);

  // Zoom out so the headquarters and the bank are both on screen.
  const center = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.move(center.x, center.y);
  const zoomLevel = page.getByLabel("Zoom level");
  await expect(zoomLevel).toHaveText("100%");
  for (let step = 0; step < 7; step++) await page.mouse.wheel(0, 200);
  await expect(zoomLevel).toHaveText("51%");
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await frames(page);

  // Open the Buildings tab, press Build Port, and the status line says where.
  const hqAt = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hqAt.x, hqAt.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.locator("#production-group-toggle-buildings").click();
  const buildPort = page.getByRole("button", { name: /Build Port/ });
  await expect(buildPort).toBeVisible();
  await expect(buildPort).toBeEnabled();
  // The first time, the button is highlighted until it is pressed.
  await expect(buildPort).toHaveClass(/new-hint/);
  await buildPort.click();
  await expect(buildPort).not.toHaveClass(/new-hint/);
  await expect(buildPort).toHaveAttribute("aria-pressed", "true");
  await expect(message(page)).toContainText("Port on a river bank");

  // Land next to the headquarters is refused with the reason; the bank is accepted.
  const land = await tilePoint(page, home.x + 4, home.y - 4);
  await page.mouse.move(land.x, land.y);
  await expect(message(page)).toHaveText("Build a port on a river bank.");
  const bank = await tilePoint(page, site.x, site.y);
  await page.mouse.move(bank.x, bank.y);
  await expect(message(page)).toHaveText(
    /^Left click to build the Port\. Its ships can sail \d+ water tiles from here\.$/,
  );
  await capture(page, info, "port-preview.png");

  // Place it, then let it finish.
  await page.mouse.click(bank.x, bank.y);
  await expect(message(page)).toHaveText("Port under construction.");
  await page.getByRole("button", { name: /^Pause/ }).click();
  await advance(page, 320);
  const port = ((await snapshot(page)).entities as unknown as Entity[]).find(
    (e) => e.kind === "port",
  )!;
  expect(port, "the Port exists").toBeTruthy();
  expect(port.construction).toBe(0);
  expect(Math.floor(port.x / 1000)).toBe(site.x);
  expect(Math.floor(port.y / 1000)).toBe(site.y);

  // Select the Port: it lists ships only.
  await frames(page);
  const portAt = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    port.id,
  );
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.mouse.click(portAt.x, portAt.y);
  await expect(page.locator("#selection-title")).toHaveText("Port");
  await expect(page.locator("#production-title")).toHaveText("Port production");
  const gunboat = page.locator("#produce-gunboat");
  await expect(gunboat).toBeVisible();
  await expect(gunboat).toBeEnabled();
  await expect(page.locator("#produce-soldier")).toBeHidden();
  // The detail line speaks only for the ships shown, not the hidden base
  // units the Port cannot train (#347).
  await page.locator("#selection-title").hover();
  await expect(page.locator("#production-detail")).toHaveText(
    "Point or tab to a unit for details.",
  );

  // Switching producers with a control-group key hides the tile under a
  // resting pointer; the line must not keep describing it (#403).
  const detail = page.locator("#production-detail");
  await page.keyboard.press("Shift+Digit2");
  const hqNow = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hqNow.x, hqNow.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.keyboard.press("Shift+Digit1");
  await page.keyboard.press("Digit2");
  await expect(page.locator("#production-title")).toHaveText("Port production");
  await frames(page);
  await gunboat.hover();
  await expect(detail).toContainText(DEFINITIONS.gunboat.name);
  await page.keyboard.press("Digit1");
  await expect(page.locator("#production-title")).toHaveText("Base production");
  // (It shows the idle summary, or a base unit if the browser re-checks
  // the element under the resting pointer.)
  await expect(detail).not.toContainText(DEFINITIONS.gunboat.name);
  // The other way: hover Sentinel at the headquarters (the sidebar scrolls
  // to it), then recall the Port. At 1366x768 the pointer then rests inside
  // the Port's grid without a pointer move, and main kept saying Sentinel.
  await page.locator("#production-group-toggle-infantry").click();
  await page.locator("#produce-soldier").hover();
  await expect(detail).toContainText(DEFINITIONS.soldier.name);
  await page.keyboard.press("Digit2");
  await expect(page.locator("#production-title")).toHaveText("Port production");
  await expect(detail).not.toContainText(DEFINITIONS.soldier.name);
  // Moving onto Gunboat describes it again.
  await frames(page);
  const tile = (await gunboat.boundingBox())!;
  await page.mouse.move(tile.x + tile.width / 2 + 4, tile.y + tile.height / 2);
  await expect(detail).toContainText(DEFINITIONS.gunboat.name);

  const credits = (await snapshot(page)).players[0].credits as number;
  await gunboat.click();
  await expect
    .poll(async () => (await snapshot(page)).players[0].credits)
    .toBeLessThan(credits);
  await expect(page.locator("#queue-count")).toHaveText(/^1 \//);

  // Repeated ship orders share a row local to this Port.
  await gunboat.click();
  await gunboat.click();
  const rows = page.locator("#queue .queue-item");
  await expect(rows.locator("strong")).toHaveText(
    `${DEFINITIONS.gunboat.name} X3`,
  );
  await expect(page.locator("#queue-count")).toHaveText("3 / 5");
  await expect(rows.locator(".queue-order-actions")).toBeHidden();
  await expect(page.locator("#queue-individual")).toBeHidden();
  await page.keyboard.press("Digit1");
  await expect(rows).toHaveCount(0);
  await page.keyboard.press("Digit2");
  await expect(rows.locator("strong")).toHaveText(
    `${DEFINITIONS.gunboat.name} X3`,
  );
  await page.getByRole("button", { name: /^Pause/ }).click();
  const shipOrders = await page.evaluate(
    (id) =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((entity) => entity.id === id)!.queue,
    port.id,
  );
  await expect(rows.locator("small")).toHaveText(
    `${Math.ceil(shipOrders[0]!.remaining / TICKS_PER_SECOND)}s`,
  );
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await rows.locator(".queue-cancel").click();
  await expect(rows.locator("strong")).toHaveText(
    `${DEFINITIONS.gunboat.name} X2`,
  );
  const remainingShipOrders = (await snapshot(page)).entities.find(
    (entity) => entity.id === port.id,
  )!.queue;
  expect(remainingShipOrders.map((item) => item.id)).toEqual(
    shipOrders.slice(0, 2).map((item) => item.id),
  );

  // The Gunboat is built and appears on the water beside the Port.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await advance(page, 320);
  await frames(page);
  const after = await snapshot(page);
  const ship = (after.entities as unknown as Entity[]).find(
    (e) => e.kind === "gunboat",
  )!;
  expect(ship, "the Gunboat exists").toBeTruthy();
  const tileAt = (e: Entity) =>
    (after.map.terrain as number[])[
      Math.floor(e.y / 1000) * after.map.width + Math.floor(e.x / 1000)
    ];
  expect(tileAt(ship)).toBe(2);

  // Ordered far inland, it stays on the water.
  await stage(
    page,
    `session.issue({ type: "move", entityIds: [arg], destination: { x: 3500, y: 30500 } });`,
    ship.id,
  );
  await advance(page, 400);
  const sailed = await snapshot(page);
  const moved = (sailed.entities as unknown as Entity[]).find(
    (e) => e.id === ship.id,
  )!;
  expect([2, 3]).toContain(
    (sailed.map.terrain as number[])[
      Math.floor(moved.y / 1000) * sailed.map.width + Math.floor(moved.x / 1000)
    ],
  );
  await frames(page);
  await capture(page, info, "port-and-gunboat.png");
  expect(errors).toEqual([]);
});
