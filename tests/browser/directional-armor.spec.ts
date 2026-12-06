import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import type { view as View } from "../../apps/web/src/game/session";
import type {
  revealVision as RevealVision,
  spawnEntity as SpawnEntity,
} from "../../packages/simulation/src";

// Directional Tank armor (#633) through the real interface at both sizes:
// the chassis-front chevron turns as the Tank drives, and stays put while
// the Tank turns to fire at an enemy behind it.

const pause = (page: Page) =>
  page.getByRole("button", { name: /^Pause/ }).click();
const resume = async (page: Page) => {
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
};
const point = (page: Page, id: number) =>
  page.evaluate((i) => window.__BAC__!.screenPoint(i)!, id);
const hull = (page: Page, id: number) =>
  page.evaluate(
    (i) => window.__BAC__!.hulls().find((h) => h.id === i)?.heading,
    id,
  );

const simulation =
  "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");

test("the chassis chevron follows the Tank's movement, not its aim", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await pause(page);

  // A Tank beside the headquarters, chassis pointing east.
  const tankId = await page.evaluate(
    async ({ path, session }) => {
      const { view }: { view: typeof View } = await import(
        /* @vite-ignore */ session
      );
      const { spawnEntity }: { spawnEntity: typeof SpawnEntity } = await import(
        /* @vite-ignore */ path
      );
      const hq = view.state.entities.find(
        (e) => e.owner === 0 && e.kind === "headquarters",
      )!;
      const tank = spawnEntity(view.state, "tank", 0, {
        x: hq.x + 3500,
        y: hq.y - 500,
      });
      tank.hullFacing = 0;
      tank.facing = 0;
      return tank.id;
    },
    { path: simulation, session: "/src/game/session.ts" },
  );
  await resume(page);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await expect.poll(() => hull(page, tankId)).toBe(0);

  // Select it with a click and send it south with a right click.
  const at = await point(page, tankId);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#selection-title")).toHaveText("Tank");
  await expect(page.locator("#classes-value")).toContainText(
    "front 75% · sides 100% · rear 150%",
  );
  await page.mouse.click(at.x, at.y + 150, { button: "right" });
  await expect
    .poll(async () => Math.sin((await hull(page, tankId)) ?? 0), {
      timeout: 20_000,
    })
    .toBeGreaterThan(0.7);

  // An enemy Sentinel straight behind it (north): the Tank turns to fire,
  // and the chevron stays pointing south.
  await pause(page);
  const enemyId = await page.evaluate(
    async ({ path, session, id }) => {
      const { view }: { view: typeof View } = await import(
        /* @vite-ignore */ session
      );
      const {
        spawnEntity,
        revealVision,
      }: {
        spawnEntity: typeof SpawnEntity;
        revealVision: typeof RevealVision;
      } = await import(/* @vite-ignore */ path);
      const tank = view.state.entities.find((e) => e.id === id)!;
      tank.order = { type: "idle" };
      const enemy = spawnEntity(view.state, "soldier", 1, {
        x: tank.x,
        y: tank.y - 3000,
      });
      enemy.order = { type: "idle" };
      enemy.weapon!.nextAttack = 1_000_000;
      revealVision(view.state);
      return enemy.id;
    },
    { path: simulation, session: "/src/game/session.ts", id: tankId },
  );
  const heading = (await hull(page, tankId))!;
  await resume(page);
  await expect
    .poll(
      async () => {
        const s = await page.evaluate(() => window.__BAC__!.snapshot().state);
        const enemy = s.entities.find((e) => e.id === enemyId);
        return !enemy || enemy.health < enemy.maxHealth;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  const tank = (
    await page.evaluate(() => window.__BAC__!.snapshot().state)
  ).entities.find((e) => e.id === tankId)!;
  expect(Math.sin(tank.facing)).toBeLessThan(-0.7);
  expect(await hull(page, tankId)).toBe(heading);
  expect(errors).toEqual([]);
});
