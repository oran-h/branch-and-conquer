import { expect, test, type Page } from "@playwright/test";
import { KEYBOARD_TEST_BUDGET, startMatch } from "./keyboard-match";

// #603: P arms Patrol like the button, next to E (Attack move) and X (Stop),
// and only while the button is enabled.

const patrolButton = (page: Page) =>
  page.getByRole("button", { name: "Patrol", exact: true });

const selectedIds = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);

test("P arms and disarms Patrol, and the next click issues the patrol (#603)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  const button = patrolButton(page);
  await expect(button.locator("kbd")).toHaveText("P");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  // The panel enables Patrol on its next render after the selection changes.
  await expect(button).toBeEnabled();

  await page.keyboard.press("KeyP");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#message")).toHaveText(
    "Click the far end of the patrol route. Esc cancels.",
  );
  await page.keyboard.press("KeyP");
  await expect(button).toHaveAttribute("aria-pressed", "false");

  const ids = await selectedIds(page);
  const unit = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    ids[0]!,
  );
  await page.keyboard.press("KeyP");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(unit.x + 3 * 40, unit.y);
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(() =>
      page.evaluate(
        (selected) =>
          window
            .__BAC__!.snapshot()
            .state.entities.filter(
              (e) => selected.includes(e.id) && e.order.type === "patrol",
            ).length,
        ids,
      ),
    )
    .toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("P does nothing while the Patrol button is disabled (#603)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  const button = patrolButton(page);

  // No combat unit selected (order controls are hidden and Patrol is disabled).
  await page.keyboard.press("Escape");
  await expect.poll(() => selectedIds(page)).toEqual([]);
  await expect(button).toBeHidden();
  await expect(page.locator("#patrol")).toBeDisabled();
  await page.keyboard.press("KeyP");
  await expect(page.locator("#patrol")).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  // Immediate G -> P without waiting for the panel's polling interval (#603).
  await page.keyboard.press("Escape");
  await expect.poll(() => selectedIds(page)).toEqual([]);
  await page.keyboard.press("KeyG");
  await page.keyboard.press("KeyP");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("KeyP");
  await expect(button).toHaveAttribute("aria-pressed", "false");

  // Paused, with the combat units selected again (immediate Space -> P).
  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeVisible();
  await expect(button).toBeDisabled();
  await page.keyboard.press("KeyP");
  await expect(button).toHaveAttribute("aria-pressed", "false");

  // Focused dropdown keeps its keys while the match runs and Patrol is enabled.
  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeHidden();
  await expect(button).toBeEnabled();
  await page.locator("#event-history-toggle").click();
  const filter = page.locator("#event-history-filter");
  await expect(filter).toBeVisible();
  await filter.focus();
  await page.keyboard.press("KeyP");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  expect(errors).toEqual([]);
});
