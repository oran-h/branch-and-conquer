import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { IRON_CURTAIN_COST } from "../../packages/content/src/index";
import type { view as View } from "../../apps/web/src/game/session";
import type {
  revealVision as RevealVision,
  spawnEntity as SpawnEntity,
} from "../../packages/simulation/src";

// The Iron Curtain (#810) through the real interface at both sizes: bought
// from the headquarters, cast with a click on the player's Sentinels, which
// then turn red and take no damage from an enemy Turret beside them.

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

test("casts an Iron Curtain from the headquarters and its units turn red and take no damage", async ({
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

  // A Sentinel of the player's, where the curtain will go.
  const sentinel = (await snapshot(page)).entities.find(
    (e) => e.kind === "soldier" && e.owner === 0,
  )!;

  // Bought natively: select the headquarters, press Iron Curtain, click.
  await page.locator("#home").click();
  const abilities = page.locator("#production-group-toggle-abilities");
  if ((await abilities.getAttribute("aria-expanded")) !== "true")
    await abilities.click();
  const button = page.locator("#iron-curtain");
  await expect(button).toContainText("Iron Curtain");
  await expect(button).toContainText(`◆ ${IRON_CURTAIN_COST}`);
  await expect(button).toContainText("Shield");
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  const at = await point(page, sentinel.id);
  await page.mouse.move(at.x, at.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.ironCurtainAim()))
    .toBeTruthy();
  // While aiming, what the circle would protect is previewed in pink.
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.ironCurtainPreview()))
    .toContain(sentinel.id);
  await page.mouse.click(at.x, at.y);
  await expect
    .poll(async () => (await snapshot(page)).ironCurtains.length)
    .toBe(1);
  await expect(page.getByText("Iron Curtain cast").first()).toBeVisible();
  await expect(button).toContainText(/\d:\d\d/);
  const covered = (await snapshot(page)).entities
    .filter((e) => e.ironCurtain)
    .map((e) => e.id);
  expect(covered).toContain(sentinel.id);
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.__BAC__!.ironCurtains().map((glow) => glow.id),
      ),
    )
    .toEqual(expect.arrayContaining(covered));
  // Once cast, the circle and the pink preview are gone.
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.ironCurtainAim()))
    .toBeUndefined();
  expect(
    await page.evaluate(() => window.__BAC__!.ironCurtainPreview()),
  ).toEqual([]);

  // An enemy Turret right beside them, within range.
  await pause(page);
  const simulation =
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");
  const session = "/src/game/session.ts";
  await page.evaluate(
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
      const target = view.state.entities.find((e) => e.id === id)!;
      spawnEntity(view.state, "turret", 1, {
        x: target.x + 2500,
        y: target.y,
      });
      revealVision(view.state);
    },
    { path: simulation, session, id: sentinel.id },
  );
  await advance(page, 60);
  const after = await snapshot(page);
  const units = covered.map((id) => after.entities.find((e) => e.id === id)!);
  for (const unit of units) expect(unit.health).toBe(unit.maxHealth);
  // The Turret did fire at them: its hits simply did nothing.
  expect(units.some((unit) => unit.lastAttackedTick >= 0)).toBe(true);
  // The selected Sentinel's label says so too.
  await page.evaluate(
    async ({ session, id }) => {
      const { view }: { view: typeof View } = await import(
        /* @vite-ignore */ session
      );
      view.selected = [id];
    },
    { session, id: sentinel.id },
  );
  await resume(page);
  await expect(
    page.getByText(/Iron Curtain · \d+s · takes no damage/).first(),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
