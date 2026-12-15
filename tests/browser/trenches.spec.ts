import { expect, test } from "@playwright/test";

test("Sentinel cancels targeting on Escape, digs two connected trenches, becomes Entrenched and the manual documents it", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  const digButton = page.locator("#dig-trench");
  await expect(digButton).toBeHidden();

  const sentinel = await page.evaluate(() => {
    const s = window
      .__BAC__!.snapshot()
      .state.entities.find((e) => e.owner === 0 && e.kind === "soldier")!;
    return { id: s.id, pt: window.__BAC__!.screenPoint(s.id)! };
  });

  await page.mouse.click(sentinel.pt.x, sentinel.pt.y);
  await expect(digButton).toBeVisible();
  await expect(digButton).toBeEnabled();

  // Enter targeting mode and cancel with Escape.
  await digButton.click();
  await expect(digButton).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(digButton).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#message")).toHaveText(
    "Trench digging cancelled.",
  );

  // Dig 2 tiles east (outside HQ exit clearance), then walk the Sentinel into the trench.
  await digButton.click();
  const trench1 = { x: sentinel.pt.x + 80, y: sentinel.pt.y };
  await page.mouse.move(trench1.x, trench1.y);
  await page.mouse.click(trench1.x, trench1.y);

  await expect(digButton).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#credits")).toHaveText("300");

  // Order the Sentinel into its own trench and advance until it is entrenched.
  await page.mouse.click(trench1.x, trench1.y, { button: "right" });
  await page.evaluate(() => window.__BAC__!.advance(60));
  await expect(page.locator("#selection-description")).toContainText(
    "Entrenched (−35% damage)",
  );

  // Dig a connected adjacent trench 1 tile to the right.
  await digButton.click();
  await page.mouse.move(trench1.x + 40, trench1.y);
  await page.mouse.click(trench1.x + 40, trench1.y);

  await expect
    .poll(() =>
      page.evaluate(() => window.__BAC__!.snapshot().state.trenches.length),
    )
    .toBe(2);

  const fill = page.locator("#fill-trench");
  await expect(fill).toBeVisible();
  await fill.click();
  await expect(fill).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("#message")).toHaveText(
    "Trench filling cancelled.",
  );
  const creditsBeforeFill = await page.evaluate(
    () => window.__BAC__!.snapshot().state.players[0].credits,
  );
  await fill.click();
  await page.mouse.click(trench1.x + 40, trench1.y);
  await expect
    .poll(() =>
      page.evaluate(() => window.__BAC__!.snapshot().state.trenches.length),
    )
    .toBe(1);
  await expect
    .poll(() =>
      page.evaluate(() => window.__BAC__!.snapshot().state.players[0].credits),
    )
    .toBe(creditsBeforeFill + 30);
  await expect(fill).toHaveAttribute("aria-pressed", "false");

  await page.screenshot({
    path: test.info().outputPath("occupied-trenches.png"),
  });

  // Field manual documents Dig trench, cover bonus, and blocking behavior.
  await page.getByRole("button", { name: "How to play" }).click();
  await expect(page.locator("#help-dialog")).toContainText("Dig trench");
  await expect(page.locator("#help-dialog")).toContainText("Fill trench");
  await expect(page.locator("#help-dialog")).toContainText(
    "35% damage reduction",
  );
  expect(errors).toEqual([]);
});
