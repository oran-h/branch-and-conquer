import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { DEFINITIONS } from "../../packages/content/src/index";
import type { view as View } from "../../apps/web/src/game/session";
import type {
  revealVision as RevealVision,
  spawnEntity as SpawnEntity,
} from "../../packages/simulation/src";

// The Attack Dog (#423) through the real interface at both sizes: bought
// from the Infantry group, sent at an enemy Sentinel with a right click,
// and the bitten Sentinel shown pinned with a countdown.

const DOG = DEFINITIONS["attack-dog"];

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

test("buys an Attack Dog, sends it at an enemy Sentinel and shows the pin", async ({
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
  const produce = page.locator("#produce-attack-dog");
  await expect(produce).toContainText("Attack Dog");
  await expect(produce).toContainText(`◆ ${DOG.cost}`);
  await produce.click();
  await pause(page);
  await advance(page, DOG.buildTicks + 40);
  const dog = (await snapshot(page)).entities.find(
    (e) => e.kind === "attack-dog" && e.owner === 0,
  )!;
  expect(dog).toBeDefined();

  // An enemy Sentinel a few tiles from it, in sight and holding its fire.
  const simulation =
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");
  const enemyId = await page.evaluate(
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
      // Out in the open below the base, clear of the player's Sentinels.
      const enemy = spawnEntity(view.state, "soldier", 1, {
        x: at.x + 3000,
        y: at.y + 3000,
      });
      enemy.order = { type: "idle" };
      enemy.weapon!.nextAttack = 1_000_000;
      // The player's Sentinels hold fire, so the dog reaches it first.
      for (const own of view.state.entities)
        if (own.owner === 0 && own.kind === "soldier")
          own.weapon!.nextAttack = 1_000_000;
      revealVision(view.state);
      return enemy.id;
    },
    {
      path: simulation,
      at: { x: dog.x, y: dog.y },
      session: "/src/game/session.ts",
    },
  );
  await resume(page);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  // Select the dog with a click and right-click the Sentinel.
  const dogAt = await point(page, dog.id);
  await page.mouse.click(dogAt.x, dogAt.y);
  await expect(page.locator("#selection-title")).toHaveText("Attack Dog");
  const enemyAt = await point(page, enemyId);
  await page.mouse.click(enemyAt.x, enemyAt.y, { button: "right" });

  // The bite pins it, and the field shows the countdown over it.
  await expect
    .poll(
      async () => {
        const s = await snapshot(page);
        const enemy = s.entities.find((e) => e.id === enemyId);
        return (enemy?.pinnedUntil ?? 0) > s.tick;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.pins()))
    .toContainEqual({
      id: enemyId,
      label: expect.stringMatching(/^PINNED [1-3]s$/),
    });
  expect(errors).toEqual([]);
});
