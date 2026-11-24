import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { altitudeOf } from "../../apps/web/src/art/presentation";
import type { view as View } from "../../apps/web/src/game/session";
import type { spawnEntity as SpawnEntity } from "../../packages/simulation/src/entities";

type ScreenPoint = { x: number; y: number };

/**
 * Screen position of a world point and the screen size of one simulation
 * unit. The blue headquarters (id 1) and a second entity give the camera's
 * offset and its uniform zoom.
 */
async function view(page: Page) {
  return page.evaluate(() => {
    const game = window.__BAC__!;
    const s = game.snapshot().state;
    const a = s.entities.find((e) => e.id === 1)!;
    const b = s.entities.find((e) => e.id === 3)!;
    const pa = game.screenPoint(1)!,
      pb = game.screenPoint(3)!;
    const scale = (pb.x - pa.x) / (b.x - a.x);
    return { ax: a.x, ay: a.y, px: pa.x, py: pa.y, scale };
  });
}

const tilePoint = async (
  page: Page,
  tileX: number,
  tileY: number,
): Promise<ScreenPoint> => {
  const v = await view(page);
  return {
    x: v.px + ((tileX + 0.5) * 1000 - v.ax) * v.scale,
    y: v.py + ((tileY + 0.5) * 1000 - v.ay) * v.scale,
  };
};

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

const selected = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);

/** The player's own Aircraft, if it exists. */
const aircraft = async (page: Page) =>
  (await state(page)).entities.find(
    (e) => e.kind === "aircraft" && e.owner === 0,
  );

/** The point a click must hit to land on an aircraft's drawn body. */
async function bodyPoint(page: Page, id: number): Promise<ScreenPoint> {
  const ground = await page.evaluate(
    (entityId) => window.__BAC__!.screenPoint(entityId)!,
    id,
  );
  // The body is drawn `altitude` pixels (at zoom 1) above the ground
  // position. A simulation unit is 0.04 pixels at zoom 1, so the camera's
  // zoom is the measured screen size of a unit divided by 0.04.
  const zoom = (await view(page)).scale / 0.04;
  return { x: ground.x, y: ground.y - altitudeOf("aircraft") * zoom };
}

async function drawnView(page: Page) {
  // Every use follows a Resume. Until the paused banner is gone it can
  // swallow a click, so wait for it as the other pointer specs do.
  await expect(page.locator("#paused-banner")).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.viewDrawn()))
    .toBe(true);
}

async function evidence(
  page: Page,
  testInfo: TestInfo,
  name: string,
  around: ScreenPoint,
) {
  await mkdir("output/playwright", { recursive: true });
  // Keep the pause banner out of the captured pictures.
  await page.addStyleTag({ content: "#paused-banner{visibility:hidden}" });
  const size = page.viewportSize()!;
  const width = 360,
    height = 260;
  const x = Math.max(0, Math.min(size.width - width, around.x - width / 2));
  const y = Math.max(0, Math.min(size.height - height, around.y - height / 2));
  await page.screenshot({
    path: `output/playwright/aircraft-${name}-${testInfo.project.name}.png`,
    clip: { x, y, width, height },
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: /^Resume/ }).click();
  await drawnView(page);
});

test("a click on the Aircraft's drawn body selects it when it is drawn over a Sentinel", async ({
  page,
}) => {
  await page.getByRole("button", { name: /^Pause/ }).click();
  const simulation =
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");
  // The Attack Helicopter's body is drawn 950 simulation units above its
  // ground position, so at (12500, 34450) it covers the Sentinel at (12500, 33500).
  const { sentinel, plane } = await page.evaluate(async (path) => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const { spawnEntity }: { spawnEntity: typeof SpawnEntity } = await import(
      /* @vite-ignore */ path
    );
    const sentinel = spawnEntity(view.state, "soldier", 0, {
      x: 12500,
      y: 33500,
    });
    const plane = spawnEntity(view.state, "aircraft", 0, {
      x: 12500,
      y: 34450,
    });
    return { sentinel: sentinel.id, plane: plane.id };
  }, simulation);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await drawnView(page);
  const body = await bodyPoint(page, plane);
  const sentinelAt = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    sentinel,
  );
  // The body is drawn right over the Sentinel's own screen position.
  expect(Math.hypot(body.x - sentinelAt.x, body.y - sentinelAt.y)).toBeLessThan(
    6,
  );
  await page.mouse.click(body.x, body.y);
  await expect.poll(() => selected(page)).toEqual([plane]);
  await expect(page.locator("#selection-title")).toHaveText(
    "Attack Helicopter",
  );
});

test("produces an Aircraft, selects it by its drawn body, and sends it over a rock a Sentinel cannot cross", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // Produce it from the headquarters like any unit. It costs more than the
  // starting credits, so give the player enough first.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    view.state.players[0].credits = 1000;
  });
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  const credits = (await state(page)).players[0].credits;
  // Flyers are listed under "Vehicles & Siege", which starts collapsed.
  await page.locator("#production-group-toggle-vehicles").click();
  const button = page.locator("#produce-aircraft");
  await expect(button).toBeEnabled();
  await button.click();
  // The command runs on the next simulation tick, then the cost is paid.
  await expect
    .poll(async () => {
      const s = await state(page);
      return {
        queued: s.entities
          .find((e) => e.id === 1)!
          .queue.some((item) => item.kind === "aircraft"),
        paid: s.players[0].credits <= credits - 550 + 40,
      };
    })
    .toEqual({ queued: true, paid: true });
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(420));
  const plane = (await aircraft(page))!;
  expect(plane).toBeDefined();
  await page.getByRole("button", { name: /^Resume/ }).click();
  await drawnView(page);

  // A click on the ground under it, where its shadow is, does not select it;
  // a click on its drawn body does.
  const ground = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    plane.id,
  );
  await page.mouse.click(ground.x, ground.y);
  expect(await selected(page)).not.toContain(plane.id);
  const body = await bodyPoint(page, plane.id);
  await page.mouse.click(body.x, body.y);
  await expect.poll(() => selected(page)).toEqual([plane.id]);
  await expect(page.locator("#selection-title")).toHaveText(
    "Attack Helicopter",
  );
  await evidence(page, testInfo, "selected", body);

  // Order it onto a rock tile. A Sentinel given the same order is sent to
  // the nearest open tile instead, so the rock itself is the control.
  const rock = await tilePoint(page, 19, 42);
  await page.mouse.click(rock.x, rock.y, { button: "right" });
  await expect
    .poll(async () => (await aircraft(page))!.order.type)
    .toBe("move");
  const order = (await aircraft(page))!.order;
  if (order.type !== "move") throw new Error("expected a move order");
  // Its goal is the clicked point, on a rock tile, and was not moved.
  const goal = order.destination;
  expect([Math.floor(goal.x / 1000), Math.floor(goal.y / 1000)]).toEqual([
    19, 42,
  ]);
  const map = (await state(page)).map;
  expect(map.terrain[42 * map.width + 19]).not.toBe(0);
  // Finish the flight in exact ticks rather than wall-clock time.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(200));
  const arrived = (await aircraft(page))!;
  expect(arrived.order.type).toBe("idle");
  expect(Math.hypot(arrived.x - goal.x, arrived.y - goal.y)).toBeLessThan(160);
  await evidence(page, testInfo, "over-rock", await bodyPoint(page, plane.id));

  // Control: a Sentinel given the same order is sent to open ground instead.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await drawnView(page);
  const sentinelPoint = await page.evaluate(() =>
    window.__BAC__!.screenPoint(3)!,
  );
  await page.mouse.click(sentinelPoint.x, sentinelPoint.y);
  await expect.poll(() => selected(page)).toEqual([3]);
  await page.mouse.click(rock.x, rock.y, { button: "right" });
  const orderOf = async () =>
    (await state(page)).entities.find((e) => e.id === 3)!.order;
  await expect.poll(async () => (await orderOf()).type).toBe("move");
  const sentinelOrder = await orderOf();
  if (sentinelOrder.type !== "move") throw new Error("expected a move order");
  expect([
    Math.floor(sentinelOrder.destination.x / 1000),
    Math.floor(sentinelOrder.destination.y / 1000),
  ]).not.toEqual([19, 42]);
  expect(errors).toEqual([]);
});
