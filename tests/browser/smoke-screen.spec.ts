import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { SMOKE_SCREEN_COST } from "../../packages/content/src/index";
import type { view as View } from "../../apps/web/src/game/session";
import type {
  revealVision as RevealVision,
  spawnEntity as SpawnEntity,
} from "../../packages/simulation/src";

// The Smoke Screen (#630) through the real interface at both sizes: bought
// from the headquarters, laid with a click on the player's Sentinels, and
// an enemy Turret beside the cloud neither hits them nor is hit from it.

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

test("lays a Smoke Screen from the headquarters and blocks fire across its edge", async ({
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

  // A Sentinel of the player's, where the cloud will go.
  const sentinel = (await snapshot(page)).entities.find(
    (e) => e.kind === "soldier" && e.owner === 0,
  )!;

  // Bought natively: select the headquarters, press Smoke Screen, click.
  await page.locator("#home").click();
  const abilities = page.locator("#production-group-toggle-abilities");
  if ((await abilities.getAttribute("aria-expanded")) !== "true")
    await abilities.click();
  const button = page.locator("#smoke-screen");
  await expect(button).toContainText("Smoke Screen");
  await expect(button).toContainText(`◆ ${SMOKE_SCREEN_COST}`);
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  const at = await point(page, sentinel.id);
  await page.mouse.click(at.x, at.y);
  await expect
    .poll(async () => (await snapshot(page)).smokeScreens.length)
    .toBe(1);
  const state = await snapshot(page);
  expect(state.smokeScreens[0]!.owner).toBe(0);
  await expect(page.getByText("Smoke Screen laid").first()).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.smokeScreens().length))
    .toBe(1);

  // An enemy Turret just outside the cloud, within range of the Sentinels.
  await pause(page);
  const simulation =
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");
  const turretId = await page.evaluate(
    async ({ path, session }) => {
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
      const cloud = view.state.smokeScreens[0]!;
      const turret = spawnEntity(view.state, "turret", 1, {
        x: cloud.tileX * 1000 + 500 + 3500,
        y: cloud.tileY * 1000 + 500,
      });
      revealVision(view.state);
      return turret.id;
    },
    { path: simulation, session: "/src/game/session.ts" },
  );
  await advance(page, 60);
  const after = await snapshot(page);
  const turret = after.entities.find((e) => e.id === turretId)!;
  expect(turret.health).toBe(turret.maxHealth);
  const inside = after.entities.filter(
    (e) =>
      e.owner === 0 &&
      e.kind === "soldier" &&
      Math.hypot(
        e.x - (after.smokeScreens[0]!.tileX * 1000 + 500),
        e.y - (after.smokeScreens[0]!.tileY * 1000 + 500),
      ) <= 2500,
  );
  expect(inside.length).toBeGreaterThan(0);
  for (const unit of inside) expect(unit.health).toBe(unit.maxHealth);
  expect(errors).toEqual([]);
});
