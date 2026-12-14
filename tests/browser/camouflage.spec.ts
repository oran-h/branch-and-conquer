import { expect, test, type Page } from "@playwright/test";
import { openMoreOrders } from "./menu-helpers";
import type * as Session from "../../apps/web/src/game/session";

// Camouflage (#321): the V key and the button hide selected Sentinels, the
// button shows the side's stock and why it can't be used, and the player's
// own hidden Sentinels are drawn faded.

const session = "/src/game/session.ts";
const scene = "/src/game/create-renderer.ts";

type Unit = {
  id: number;
  owner: number;
  kind: string;
  camouflagedUntil: number;
};

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot());

/** Blue's starting Sentinels, lowest id first. */
async function sentinels(page: Page): Promise<Unit[]> {
  const { state } = await snapshot(page);
  return (state.entities as unknown as Unit[])
    .filter((e) => e.owner === 0 && e.kind === "soldier")
    .sort((a, b) => a.id - b.id);
}

/** Sets Blue's camouflage stock and selection, then draws a frame. */
async function prepare(page: Page, stock: number, selected: number[]) {
  await page.evaluate(
    async ({ path, stock, selected }) => {
      const { view }: typeof Session = await import(/* @vite-ignore */ path);
      view.state.players[0].camouflage = stock;
      view.selected = selected;
      window.__BAC__!.advance(1);
    },
    { path: session, stock, selected },
  );
}

/** The alpha of the image drawn for an entity. */
const alpha = (page: Page, id: number) =>
  page.evaluate(
    async ({ path, id }) => {
      const { battle } = await import(/* @vite-ignore */ path);
      const renderer = (
        battle as unknown as {
          battlefieldRenderer: {
            entities: { spriteFor(id: number): { alpha: number } | undefined };
          };
        }
      ).battlefieldRenderer;
      return renderer.entities.spriteFor(id)?.alpha ?? null;
    },
    { path: scene, id },
  );

const hidden = async (page: Page, id: number) => {
  const { state } = await snapshot(page);
  const unit = (state.entities as unknown as Unit[]).find((e) => e.id === id)!;
  return unit.camouflagedUntil > state.tick;
};

test("V and the Camouflage button hide selected Sentinels and show the stock", async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  const pause = page.locator("#pause");
  await pause.click();
  const [first, second] = await sentinels(page);
  const button = page.locator("#camouflage");
  const count = page.locator("#camouflage-count");

  // Hidden until a Sentinel is selected.
  await prepare(page, 2, []);
  await expect(button).toBeHidden();

  // Paused: visible with the stock, but disabled with the reason.
  await prepare(page, 2, [first!.id]);
  await openMoreOrders(page);
  await expect(button).toBeVisible();
  await expect(button.locator("kbd")).toHaveText("V");
  await expect(count).toHaveText("×2");
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute("title", /Resume the match/);
  await expect(page.locator(".camouflage-icon")).toBeVisible();

  // The V key, while running.
  await pause.click();
  await page.keyboard.press("KeyV");
  await pause.click();
  await expect.poll(() => hidden(page, first!.id)).toBe(true);
  await expect(count).toHaveText("×1");
  // The player's own hidden Sentinel is drawn faded; the other is not.
  await expect.poll(() => alpha(page, first!.id)).toBeLessThan(0.5);
  expect(await alpha(page, second!.id)).toBe(1);

  // The button, while running.
  await page.evaluate(
    async ({ path, id }) => {
      const { view }: typeof Session = await import(/* @vite-ignore */ path);
      view.selected = [id];
    },
    { path: session, id: second!.id },
  );
  await pause.click();
  await expect(button).toBeEnabled();
  await button.click();
  await pause.click();
  await expect.poll(() => hidden(page, second!.id)).toBe(true);
  await expect(count).toHaveText("×0");

  // Out of camouflage: the reason shows while the match runs.
  await prepare(page, 0, [first!.id, second!.id]);
  await expect(count).toHaveText("×0");
  await pause.click();
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute(
    "title",
    /No camouflage|Already camouflaged/,
  );
  await pause.click();
  expect(errors).toEqual([]);
});
