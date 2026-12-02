import { expect, test, type Page } from "@playwright/test";
import { KEYBOARD_TEST_BUDGET, startMatch } from "./keyboard-match";

// #507: Dig trench, Strike drone and Airstrike aiming end on their own when the selection
// changes or the selected Sentinel dies. The status bar must then stop asking
// for a target, as it does after Esc or a right click.

const TRENCH_PROMPT =
  "Click an open tile within 2 tiles to dig a trench. Escape or right click cancels.";
const TRENCH_CANCELLED = "Trench digging cancelled.";
const DRONE_PROMPT =
  "Click explored ground to target the strike drone. Escape or right click cancels.";
const DRONE_CANCELLED = "Strike drone cancelled.";
const AIRSTRIKE_PROMPT =
  "Click the center of the run. Escape or right click cancels.";
const AIRSTRIKE_CANCELLED = "Airstrike cancelled.";

/** Selects one starting Sentinel with a real click and returns its id. */
async function selectOneSentinel(page: Page): Promise<number> {
  const id = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.owner === 0 && e.kind === "soldier")!.id,
  );
  const at = await page.evaluate((id) => window.__BAC__!.screenPoint(id), id);
  expect(at).not.toBeNull();
  await page.mouse.click(at!.x, at!.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([id]);
  return id;
}

/** Starts trench aiming for one selected Sentinel and returns its id. */
async function aimTrench(page: Page): Promise<number> {
  const id = await selectOneSentinel(page);
  await page.locator("#dig-trench").click();
  await expect(page.locator("#message")).toHaveText(TRENCH_PROMPT);
  return id;
}

test.describe("aiming prompts end with their mode (#507)", () => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);

  test("selecting the headquarters while aiming a trench says it was cancelled", async ({
    page,
  }) => {
    const errors = await startMatch(page);
    await aimTrench(page);
    await page.keyboard.press("KeyH");
    await expect(page.locator("#dig-trench")).toBeHidden();
    await expect(page.locator("#message")).toHaveText(TRENCH_CANCELLED);
    expect(errors).toEqual([]);
  });

  test("the aiming Sentinel dying says trench digging was cancelled", async ({
    page,
  }) => {
    const errors = await startMatch(page);
    const id = await aimTrench(page);
    await page.evaluate(async (id) => {
      const path = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ path);
      view.state.entities.find((e: { id: number }) => e.id === id).health = 0;
    }, id);
    await page.evaluate(() => window.__BAC__!.advance(2));
    await expect(page.locator("#message")).toHaveText(TRENCH_CANCELLED);
    expect(errors).toEqual([]);
  });

  test("selecting combat units while aiming a strike drone says it was cancelled", async ({
    page,
  }) => {
    const errors = await startMatch(page);
    await page.keyboard.press("KeyH");
    await page.locator("#strike-drone").click();
    await expect(page.locator("#message")).toHaveText(DRONE_PROMPT);
    await page.getByRole("button", { name: "Select combat units" }).click();
    await expect(page.locator("#strike-drone")).toBeHidden();
    await expect(page.locator("#message")).toHaveText(DRONE_CANCELLED);
    // Ending the aim launched nothing.
    expect(
      await page.evaluate(() => window.__BAC__!.snapshot().state.drones.length),
    ).toBe(0);
    expect(errors).toEqual([]);
  });

  test("selecting combat units while aiming an airstrike says it was cancelled", async ({
    page,
  }) => {
    const errors = await startMatch(page);
    await page.keyboard.press("KeyH");
    await page.locator("#airstrike").click();
    await expect(page.locator("#message")).toHaveText(AIRSTRIKE_PROMPT);
    await page.getByRole("button", { name: "Select combat units" }).click();
    await expect(page.locator("#airstrike")).toBeHidden();
    await expect(page.locator("#message")).toHaveText(AIRSTRIKE_CANCELLED);
    // Ending the aim called in nothing.
    expect(
      await page.evaluate(
        () => window.__BAC__!.snapshot().state.airstrikes.length,
      ),
    ).toBe(0);
    expect(errors).toEqual([]);
  });

  test("Esc still cancels trench aiming with the same message", async ({
    page,
  }) => {
    const errors = await startMatch(page);
    await aimTrench(page);
    await page.keyboard.press("Escape");
    await expect(page.locator("#message")).toHaveText(TRENCH_CANCELLED);
    expect(errors).toEqual([]);
  });
});
