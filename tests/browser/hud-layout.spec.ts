import { expect, test, type Locator, type Page } from "@playwright/test";

async function bottomEdge(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!.y + box!.height;
}

async function tabToId(page: Page, targetId: string, maxTabs = 25) {
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press("Tab");
    const active = await page.evaluate(() => document.activeElement?.id ?? "");
    if (active === targetId) return;
  }
  throw new Error(
    `Native Tab did not reach #${targetId} within ${maxTabs} keys`,
  );
}

test("checks HUD geometry above the fold and verifies visible native focus on VICTORY / DEFEAT actions", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#produce-soldier")).toBeEnabled();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  const viewport = page.viewportSize()!;
  const sidebar = page.locator(".sidebar");
  const sidebarBottom = await bottomEdge(sidebar);
  const foldLimit = Math.min(viewport.height, sidebarBottom);

  const objectiveBox = await page.locator(".objective").boundingBox();
  const armyBox = await page.locator("#select-army").boundingBox();
  const productionBox = await page.locator(".production-panel").boundingBox();
  expect(objectiveBox).not.toBeNull();
  expect(armyBox).not.toBeNull();
  expect(productionBox).not.toBeNull();

  // Objective and Select combat units sit above Base production inside the sidebar fold.
  expect(objectiveBox!.y).toBeLessThan(armyBox!.y);
  expect(armyBox!.y).toBeLessThan(productionBox!.y);
  expect(armyBox!.y + armyBox!.height).toBeLessThanOrEqual(foldLimit);
  expect(await bottomEdge(page.locator("#attack-move"))).toBeLessThanOrEqual(
    foldLimit,
  );
  expect(await bottomEdge(page.locator("#stop"))).toBeLessThanOrEqual(
    foldLimit,
  );

  // In the settled opening unselected state, all headquarters category headers
  // and the expanded Infantry buttons fit inside the fold without scrolling.
  for (const id of [
    "#production-group-toggle-infantry",
    "#production-group-toggle-vehicles",
    "#production-group-toggle-support",
    "#produce-soldier",
    "#produce-shielded-sentinel",
  ]) {
    expect(await bottomEdge(page.locator(id))).toBeLessThanOrEqual(foldLimit);
  }
  if (viewport.height >= 1000) {
    // At 1920x1080 with only Infantry expanded and an empty queue, it fits without scroll.
    const fitsWithoutScroll = await sidebar.evaluate(
      (el) => el.scrollHeight <= el.clientHeight,
    );
    expect(fitsWithoutScroll).toBe(true);
  }

  // Expanding Vehicles & Siege and Support & Economy reveals their buttons and keeps them reachable.
  await page.locator("#production-group-toggle-vehicles").click();
  await page.locator("#production-group-toggle-support").click();
  for (const id of [
    "#produce-tank",
    "#produce-artillery",
    "#produce-harvester",
    "#produce-medic",
  ]) {
    const button = page.locator(id);
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
  }
  // Restore collapsed categories so HQ actions below remain above the fold.
  await page.locator("#production-group-toggle-support").click();
  await page.locator("#production-group-toggle-vehicles").click();

  // Selecting Headquarters keeps base command actions visible above the fold.
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#airstrike")).toBeVisible();
  expect(
    await bottomEdge(page.locator("#build-sniper-tower")),
  ).toBeLessThanOrEqual(foldLimit);

  // Trigger VICTORY and verify native Tab/Shift+Tab focus is visibly rendered inside clip-path.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: {
        state: {
          entities: Array<{ owner: number; kind: string; health: number }>;
        };
      };
    };
    const redHq = view.state.entities.find(
      (e) => e.owner === 1 && e.kind === "headquarters",
    );
    if (redHq) redHq.health = 0;
    window.__BAC__!.advance(1);
  });
  const result = page.locator("#result-screen");
  await expect(result).toBeVisible();
  await expect(result).toHaveAttribute("data-outcome", "victory");
  await expect(page.locator("#result-kicker")).toHaveText(
    "MISSION ACCOMPLISHED",
  );
  await expect(page.locator("#result-title")).toHaveText("Victory.");
  await expect(result.locator(".result-summary")).toBeVisible();

  const restartBtn = page.locator("#restart");
  const inspectBtn = page.locator("#inspect-battlefield");
  const menuBtn = page.locator("#result-menu");
  // Let result entrance animation finish before taking byte-comparison captures.
  await page.waitForTimeout(550);
  const restartUnfocused = await restartBtn.screenshot();
  const inspectUnfocused = await inspectBtn.screenshot();
  const menuUnfocused = await menuBtn.screenshot();

  await tabToId(page, "restart");
  expect(await restartBtn.evaluate((el) => el.matches(":focus-visible"))).toBe(
    true,
  );
  const restartFocused = await restartBtn.screenshot();
  expect(restartFocused.equals(restartUnfocused)).toBe(false);

  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(
    "inspect-battlefield",
  );
  expect(await inspectBtn.evaluate((el) => el.matches(":focus-visible"))).toBe(
    true,
  );
  const inspectFocused = await inspectBtn.screenshot();
  expect(inspectFocused.equals(inspectUnfocused)).toBe(false);

  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(
    "result-menu",
  );
  expect(await menuBtn.evaluate((el) => el.matches(":focus-visible"))).toBe(
    true,
  );
  const menuFocused = await menuBtn.screenshot();
  expect(menuFocused.equals(menuUnfocused)).toBe(false);

  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(
    "inspect-battlefield",
  );
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("restart");
  expect(await restartBtn.evaluate((el) => el.matches(":focus-visible"))).toBe(
    true,
  );

  // Play again via Space on natively focused #restart, then trigger DEFEAT.
  await page.keyboard.press("Space");
  await expect(result).toBeHidden();
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: {
        state: {
          entities: Array<{ owner: number; kind: string; health: number }>;
        };
      };
    };
    const blueHq = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    );
    if (blueHq) blueHq.health = 0;
    window.__BAC__!.advance(1);
  });
  await expect(result).toBeVisible();
  await expect(result).toHaveAttribute("data-outcome", "defeat");
  await expect(page.locator("#result-kicker")).toHaveText("COMMAND LOST");
  await expect(page.locator("#result-title")).toHaveText("Command lost.");
  await expect(result.locator(".result-summary")).toBeVisible();

  // Navigate via native Tab to Main menu and activate it with Enter.
  await page.waitForTimeout(550);
  await tabToId(page, "result-menu");
  expect(await menuBtn.evaluate((el) => el.matches(":focus-visible"))).toBe(
    true,
  );
  await page.keyboard.press("Enter");
  await expect(result).toBeHidden();
  await expect(page.locator("#start-screen")).toBeVisible();
});
