import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { DEFINITIONS } from "../../packages/content/src/index";
import type { view as View } from "../../apps/web/src/game/session";
import type {
  revealVision as RevealVision,
  spawnEntity as SpawnEntity,
} from "../../packages/simulation/src";

// The Engineer (#142) through the real interface at both sizes: bought
// from the Infantry group, sent at a weakened enemy Turret with a right
// click, used up as the Turret changes sides, with a line in the feed.

const ENGINEER = DEFINITIONS.engineer;

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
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

test("buys an Engineer and captures a weakened enemy Turret with a right click", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await pause(page);
  await resume(page);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  // Bought natively from the Infantry group.
  await page.locator("#home").click();
  const group = page.locator("#production-group-toggle-infantry");
  if ((await group.getAttribute("aria-expanded")) !== "true")
    await group.click();
  const produce = page.locator("#produce-engineer");
  await expect(produce).toContainText("Engineer");
  await expect(produce).toContainText(`◆ ${ENGINEER.cost}`);
  await produce.click();
  await pause(page);
  await advance(page, ENGINEER.buildTicks + 40);
  const engineer = (await snapshot(page)).entities.find(
    (e) => e.kind === "engineer" && e.owner === 0,
  )!;
  expect(engineer).toBeDefined();

  // An enemy Turret a few tiles from it, in sight, below half health and
  // holding its fire, so the fragile Engineer can reach it.
  const simulation =
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");
  const turretId = await page.evaluate(
    async ({ path, at, session }) => {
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
      const turret = spawnEntity(view.state, "turret", 1, {
        x: Math.floor((at.x + 3000) / 1000) * 1000 + 500,
        y: Math.floor((at.y + 3000) / 1000) * 1000 + 500,
      });
      turret.health = Math.floor(turret.maxHealth / 2) - 1;
      turret.weapon!.nextAttack = 1_000_000;
      revealVision(view.state);
      return turret.id;
    },
    {
      path: simulation,
      at: { x: engineer.x, y: engineer.y },
      session: "/src/game/session.ts",
    },
  );
  await resume(page);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  // Select the Engineer with a click and right-click the Turret.
  const engineerAt = await point(page, engineer.id);
  await page.mouse.click(engineerAt.x, engineerAt.y);
  await expect(page.locator("#selection-title")).toHaveText("Engineer");
  const turretAt = await point(page, turretId);
  await page.mouse.click(turretAt.x, turretAt.y, { button: "right" });

  // The Turret changes sides and the Engineer is used up.
  await expect
    .poll(
      async () => {
        const s = await snapshot(page);
        return {
          owner: s.entities.find((e) => e.id === turretId)?.owner,
          engineer: s.entities.some((e) => e.id === engineer.id),
        };
      },
      { timeout: 30_000 },
    )
    .toEqual({ owner: 0, engineer: false });
  await expect(page.getByText("Enemy Turret captured").first()).toBeVisible();
  expect(errors).toEqual([]);
});
