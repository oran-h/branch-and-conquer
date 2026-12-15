import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { resolve } from "node:path";
import type * as Session from "../../apps/web/src/game/session";
import { DEFINITIONS, TERRAIN_FOREST } from "../../packages/content/src/index";
import { siteCheck } from "../../packages/simulation/src/index";
import type { GameState } from "../../packages/shared/src/index";

// The Repair Depot (#747) through the real interface at both sizes: built
// from the headquarters' Buildings tab on a site its rules accept; a
// right click on it with a Sentinel gives no order and says why; then a
// damaged Tank selected by a click and sent in by a right click on the
// depot. The depot says what it repairs while the Tank is hidden inside,
// and the Tank drives out whole.

const DEPOT = DEFINITIONS["repair-depot"];

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state) as Promise<GameState>;
const drawn = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => window.__BAC__!.viewDrawn()))
    .toBe(true);
const pause = (page: Page) =>
  page.getByRole("button", { name: /^Pause/ }).click();
const resume = async (page: Page) => {
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
};
const advance = (page: Page, ticks: number) =>
  page.evaluate((n) => window.__BAC__!.advance(n), ticks);
const point = (page: Page, id: number) =>
  page.evaluate((i) => window.__BAC__!.screenPoint(i)!, id);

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
  await drawn(page);
  await page.screenshot({ path: info.outputPath(name) });
  await style.evaluate((node) => (node as Element).remove());
}

test("builds a Repair Depot, refuses infantry, sends a damaged Tank in with a right click, and it drives out repaired", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await drawn(page);
  await pause(page);
  // Bank enough for the depot.
  await advance(page, 600);

  // Centre the view on the headquarters first, so candidate sites can be
  // checked against what is actually on screen.
  await resume(page);
  await page.locator("#home").click();
  await drawn(page);
  await pause(page);

  // A centre 5 to 7 tiles from the headquarters that its own rules accept
  // for the 3×3 hangar,
  // found from the state alone, east of it first, clear of the forest
  // (whose canopy is drawn over buildings), and only where the battlefield itself
  // (not a panel over it) is under the pointer.
  const before = await snapshot(page);
  const hq = before.entities.find(
    (e) => e.owner === 0 && e.kind === "headquarters",
  )!;
  const hx = Math.floor(hq.x / 1000),
    hy = Math.floor(hq.y / 1000);
  const nearForest = (x: number, y: number) =>
    [-1, 0, 1].some((oy) =>
      [-1, 0, 1].some(
        (ox) =>
          before.map.terrain[(y + oy) * before.map.width + x + ox] ===
          TERRAIN_FOREST,
      ),
    );
  let site: { x: number; y: number } | undefined;
  for (let r = 5; r <= 7 && !site; r++)
    for (let dx = r; dx >= -r && !site; dx--)
      for (let dy = -r; dy <= r && !site; dy++) {
        if (
          Math.max(Math.abs(dx), Math.abs(dy)) !== r ||
          nearForest(hx + dx, hy + dy) ||
          !siteCheck(before, 0, "repair-depot", hx + dx, hy + dy).ok
        )
          continue;
        const on = await tilePoint(page, hx + dx, hy + dy);
        const visible = await page.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y)?.tagName === "CANVAS",
          on,
        );
        if (visible) site = { x: hx + dx, y: hy + dy };
      }
  expect(site, "a visible depot site beside the headquarters").toBeDefined();

  // Select the headquarters, open Buildings, press Build Repair Depot, place it.
  await resume(page);
  const hqAt = await point(page, 1);
  await page.mouse.click(hqAt.x, hqAt.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.locator("#production-group-toggle-buildings").click();
  const build = page.getByRole("button", { name: /Build Repair Depot/ });
  await expect(build).toBeVisible();
  await expect(build).toBeEnabled();
  await build.click();
  const at = await tilePoint(page, site!.x, site!.y);
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y);
  await pause(page);
  await advance(page, DEPOT.buildTicks + 20);
  const built = await snapshot(page);
  const depot = built.entities.find(
    (e) => e.kind === "repair-depot" && e.owner === 0,
  )!;
  expect(depot, "the depot exists").toBeDefined();
  expect(depot.construction).toBe(0);

  // Stage a damaged Tank a few tiles away through the development session.
  const simulation = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;
  const tankId = await page.evaluate(
    async ({ simulation, depotId }) => {
      const session = "/src/game/session.ts";
      const { view }: typeof Session = await import(/* @vite-ignore */ session);
      const { spawnEntity, nearestWalkable } = (await import(
        /* @vite-ignore */ simulation
      )) as typeof import("../../packages/simulation/src");
      const state = view.state;
      const home = state.entities.find((e) => e.id === depotId)!;
      const tank = spawnEntity(
        state,
        "tank",
        0,
        nearestWalkable(state, { x: home.x + 3000, y: home.y + 1000 })!,
      );
      tank.order = { type: "idle" };
      tank.health = 90;
      return tank.id;
    },
    { simulation, depotId: depot.id },
  );
  await advance(page, 1);
  await resume(page);
  await drawn(page);

  // Infantry cannot enter: a right click on the depot with a Sentinel
  // selected gives no order and says why.
  const sentinelAt = await point(page, 3);
  await page.mouse.click(sentinelAt.x, sentinelAt.y);
  await expect(page.locator("#selection-title")).toHaveText("Sentinel");
  const refusedAt = await point(page, depot.id);
  await page.mouse.click(refusedAt.x, refusedAt.y, { button: "right" });
  await expect(page.locator("#message")).toHaveText(
    "Only ground vehicles can enter the Repair Depot.",
  );
  expect(
    (await snapshot(page)).entities.find((e) => e.id === 3)?.order.type,
  ).toBe("idle");

  // Select the Tank by a click, then right click the depot.
  const tankAt = await point(page, tankId);
  await page.mouse.click(tankAt.x, tankAt.y);
  await expect(page.locator("#selection-title")).toHaveText("Tank");
  await expect(page.locator("#control-hint")).toContainText(
    "Right-click your Repair Depot",
  );
  const depotAt = await point(page, depot.id);
  await page.mouse.click(depotAt.x, depotAt.y, { button: "right" });
  await expect
    .poll(
      async () =>
        (await snapshot(page)).entities.find((e) => e.id === depot.id)
          ?.repairBay?.id,
      { timeout: 30_000 },
    )
    .toBe(tankId);
  await pause(page);
  const inside = await snapshot(page);
  expect(inside.entities.some((e) => e.id === tankId)).toBe(false);

  // Select the depot: it says what it repairs.
  await resume(page);
  const again = await point(page, depot.id);
  await page.mouse.click(again.x, again.y);
  await expect(page.locator("#selection-title")).toHaveText("Repair Depot");
  await expect(page.locator("#selection-description")).toContainText(
    "Repairing Tank",
  );
  await pause(page);
  await capture(page, info, "repair-depot-occupied.png");

  // Whole again, it drives out beside the depot.
  await advance(page, 20 * 20);
  const after = await snapshot(page);
  const out = after.entities.find((e) => e.id === tankId)!;
  expect(out).toBeDefined();
  expect(out.health).toBe(out.maxHealth);
  expect(out.order.type).toBe("idle");
  expect(
    after.entities.find((e) => e.id === depot.id)!.repairBay,
  ).toBeUndefined();
  await resume(page);
  await drawn(page);
  await pause(page);
  await capture(page, info, "repair-depot-repaired.png");
  expect(errors).toEqual([]);
});
