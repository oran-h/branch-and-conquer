import { expect, test, type Page } from "@playwright/test";
import { restartFromPause } from "./match-controls";

// A deposit's crystals must look exhausted once it is empty, and full again
// after a restart. Measured from the pixels the game actually draws.

const PLAYER_HQ = 1;
/** The deposit next to the player's base, in view at the starting camera. */
const DEPOSIT = 1;

type Entity = { id: number; x: number; y: number; owner: number; kind: string };

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const screen = async (page: Page, id: number) =>
  (await page.evaluate((id) => window.__BAC__!.screenPoint(id), id))!;

/** Screen position and camera zoom of a deposit, measured from two entities. */
async function depositOnScreen(page: Page) {
  const current = await state(page);
  const entities = current.entities as unknown as Entity[];
  const hq = entities.find((e) => e.id === PLAYER_HQ)!,
    other = entities.find((e) => e.owner === 0 && e.kind === "soldier")!;
  const a = await screen(page, hq.id),
    b = await screen(page, other.id);
  const zoom = (a.x - b.x) / ((hq.x - other.x) * 0.04);
  const deposit = current.map.deposits.find((d) => d.id === DEPOSIT)!;
  return {
    x: a.x + (deposit.x - hq.x) * 0.04 * zoom,
    y: a.y + (deposit.y - hq.y) * 0.04 * zoom,
    zoom,
  };
}

/**
 * Counts bright crystal-green pixels in the crystals' area around a deposit,
 * read from a screenshot of the game. The deposit's amount bar, drawn below
 * the crystals, is outside the area.
 */
async function crystalPixels(page: Page): Promise<number> {
  const at = await depositOnScreen(page);
  const clip = {
    x: Math.round(at.x - 70 * at.zoom),
    y: Math.round(at.y - 75 * at.zoom),
    width: Math.round(140 * at.zoom),
    height: Math.round(100 * at.zoom),
  };
  const png = await page.screenshot({ clip });
  return page.evaluate(
    async (data) => {
      const image = await createImageBitmap(
        new Blob([new Uint8Array(data)], { type: "image/png" }),
      );
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i]!,
          g = pixels[i + 1]!,
          b = pixels[i + 2]!;
        if (g > 150 && g > r + 15 && g > b + 50) count++;
      }
      return count;
    },
    [...png],
  );
}

/** Empties the deposit in the running game's state, as harvesting would. */
const exhaust = (page: Page) =>
  page.evaluate(async (id) => {
    // Development build: the module the game itself uses. Harvesting a full
    // deposit through play takes thousands of ticks, and only drawing is
    // under test here.
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: { state: { map: { deposits: { id: number; amount: number }[] } } };
    };
    view.state.map.deposits.find((d) => d.id === id)!.amount = 0;
  }, DEPOSIT);

test("an exhausted deposit's crystals look exhausted", async ({ page }) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Fixed seed: this compares crystal art across a restart, and each match
  // gets a fresh seed (which places the crystals) unless `?seed=` fixes it.
  await page.goto("/?seed=2026");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  // Paused, nothing moves; frames are still drawn.
  await page.getByRole("button", { name: /^Pause/ }).click();

  const full = await crystalPixels(page);
  expect(full, "full crystals are visible").toBeGreaterThan(300);

  await exhaust(page);
  expect(
    (await state(page)).map.deposits.find((d) => d.id === DEPOSIT)!.amount,
  ).toBe(0);
  await expect
    .poll(() => crystalPixels(page), {
      message: "bright crystals disappear once the deposit is empty",
    })
    .toBeLessThan(full / 10);

  // A restart brings back full deposits, and their full crystals.
  await restartFromPause(page);
  await expect
    .poll(
      async () =>
        (await state(page)).map.deposits.find((d) => d.id === DEPOSIT)!.amount,
    )
    .toBeGreaterThan(0);
  await expect.poll(() => crystalPixels(page)).toBeGreaterThan(full * 0.9);
  expect(errors).toEqual([]);
});
