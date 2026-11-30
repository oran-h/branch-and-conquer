import { expect, test, type Page } from "@playwright/test";

// #502: when Clear obstacle targeting ended because the selection no longer
// held a Bulldozer, the status bar kept asking the player to click a rock.

const ASKING = "Click a rock obstacle or enemy trench to clear. Esc cancels.";
const CANCELLED = "Clear obstacle cancelled.";

/**
 * Starts a skirmish, produces a Bulldozer and selects it with a real click.
 * Returns the ids of the Bulldozer and of the headquarters.
 */
async function selectBulldozer(
  page: Page,
): Promise<{ dozer: number; hq: number; errors: string[] }> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.locator("#home").click();
  await page.locator("#production-group-toggle-vehicles").click();
  await page.locator("#produce-bulldozer").click();
  await page.evaluate(() => window.__BAC__!.advance(110));

  const ids = await page.evaluate(() => {
    const { state } = window.__BAC__!.snapshot();
    const own = (kind: string) =>
      state.entities.find((e) => e.owner === 0 && e.kind === kind)?.id ?? null;
    return { dozer: own("bulldozer"), hq: own("headquarters") };
  });
  expect(ids.dozer).not.toBeNull();
  const at = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    ids.dozer!,
  );
  expect(at).not.toBeNull();
  await page.mouse.click(at!.x, at!.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([ids.dozer]);
  return { dozer: ids.dozer!, hq: ids.hq!, errors };
}

test("selecting the headquarters while Clear obstacle targets says it was cancelled", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { hq, errors } = await selectBulldozer(page);
  const clearButton = page.locator("#clear-obstacle");
  const message = page.locator("#message");

  await page.keyboard.press("KeyC");
  await expect(clearButton).toHaveAttribute("aria-pressed", "true");
  await expect(message).toHaveText(ASKING);

  await page.keyboard.press("KeyH");
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([hq]);
  // Targeting ended with the Bulldozer deselected, and the status bar says so.
  await expect(clearButton).toBeHidden();
  await expect(message).toHaveText(CANCELLED);
  expect(errors).toEqual([]);
});

test("C again and Esc still cancel Clear obstacle with the same message", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { errors } = await selectBulldozer(page);
  const clearButton = page.locator("#clear-obstacle");
  const message = page.locator("#message");

  await page.keyboard.press("KeyC");
  await expect(message).toHaveText(ASKING);
  await page.keyboard.press("KeyC");
  await expect(clearButton).toHaveAttribute("aria-pressed", "false");
  await expect(message).toHaveText(CANCELLED);

  await page.keyboard.press("KeyC");
  await expect(message).toHaveText(ASKING);
  await page.keyboard.press("Escape");
  await expect(clearButton).toHaveAttribute("aria-pressed", "false");
  await expect(message).toHaveText(CANCELLED);
  expect(errors).toEqual([]);
});
