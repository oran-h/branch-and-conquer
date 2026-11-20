import { expect, test, type Page } from "@playwright/test";

async function selectIds(page: Page, ids: number[]): Promise<void> {
  await page.evaluate(async (ids) => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: { selected: number[] };
    };
    view.selected = ids;
  }, ids);
}

test("trains a Shielded Sentinel, updates single/mixed selection shield UI, places a mine, and selects across zoom levels", async ({
  page,
}) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();

  // Selecting a regular Sentinel hides the shield row and track.
  const regularSentinelId = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.owner === 0 && e.kind === "soldier")!.id,
  );
  await selectIds(page, [regularSentinelId]);
  await expect(page.locator("#selection-title")).toHaveText("Sentinel");
  await expect(page.locator("#selection-shield")).toBeHidden();
  await expect(page.locator("#shield-track")).toBeHidden();

  // Queue a Shielded Sentinel from Base production (costs 150 credits, 150 build ticks) and advance until it emerges.
  const initialCredits = Number(await page.locator("#credits").innerText());
  await page.locator("#produce-shielded-sentinel").click();
  await expect(page.locator("#credits")).toHaveText(
    String(initialCredits - 150),
  );
  await page.evaluate(() => window.__BAC__!.advance(160));

  const shieldedId = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find(
          (e) => e.owner === 0 && e.kind === "shielded-sentinel",
        )!.id,
  );

  // Single selection of Shielded Sentinel shows SHIELD 100 / 100, distinct portrait, and Place mine button.
  await selectIds(page, [shieldedId]);
  await expect(page.locator("#selection-title")).toHaveText(
    "Shielded Sentinel",
  );
  await expect(page.locator("#portrait")).toHaveAttribute(
    "data-portrait",
    "shielded-sentinel-0",
  );
  await expect(page.locator("#selection-shield")).toBeVisible();
  await expect(page.locator("#shield-track")).toBeVisible();
  await expect(page.locator("#shield-label")).toHaveText("SHIELD");
  await expect(page.locator("#shield-value")).toHaveText("100 / 100");
  await expect(page.locator("#place-mine")).toBeVisible();
  await expect(page.locator("#place-mine")).toBeEnabled();

  // Place a mine from the Shielded Sentinel.
  await page.locator("#place-mine").click();
  await expect(page.locator("#place-mine")).toBeDisabled();
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.__BAC__!.snapshot().state.mines.some((m) => m.owner === 0),
      ),
    )
    .toBe(true);

  // Mixed selection (regular Sentinel + Shielded Sentinel) shows combined integrity and combined shield, and hides Place mine.
  await selectIds(page, [regularSentinelId, shieldedId]);
  await expect(page.locator("#selection-title")).toHaveText("2 units selected");
  await expect(page.locator("#health-value")).toHaveText("220 / 220");
  await expect(page.locator("#selection-shield")).toBeVisible();
  await expect(page.locator("#shield-value")).toHaveText("100 / 100");
  await expect(page.locator("#place-mine")).toBeHidden();

  // Staged diagnostic state: directly set shield = 0 on the live session to verify the depleted-shield selection panel UI.
  await page.evaluate(async (id) => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: { state: { entities: Array<{ id: number; shield: number }> } };
    };
    const unit = view.state.entities.find((e) => e.id === id);
    if (unit) unit.shield = 0;
  }, shieldedId);
  await selectIds(page, [shieldedId]);
  await expect(page.locator("#selection-shield")).toBeVisible();
  await expect(page.locator("#selection-shield")).toHaveClass(/depleted/);
  await expect(page.locator("#shield-value")).toHaveText("0 / 100");

  // Staged diagnostic position: place the Shielded Sentinel idle on open ground and advance 2 ticks so its interpolated position settles without adjacent rally neighbors before testing zoom selection.
  await page.evaluate(async (id) => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: {
        state: {
          entities: Array<{
            id: number;
            x: number;
            y: number;
            order: { type: string };
          }>;
        };
      };
    };
    const unit = view.state.entities.find((e) => e.id === id);
    if (unit) {
      unit.x = 11_500;
      unit.y = 14_500;
      unit.order = { type: "idle" };
    }
    window.__BAC__!.advance(2);
  }, shieldedId);
  for (const wheelSteps of [0, 3, -2]) {
    const pt = await page.evaluate(
      (id) => window.__BAC__!.screenPoint(id)!,
      shieldedId,
    );
    await page.mouse.move(pt.x, pt.y);
    for (let i = 0; i < Math.abs(wheelSteps); i++) {
      await page.mouse.wheel(0, wheelSteps > 0 ? 200 : -200);
    }
    await page.keyboard.press("Escape");
    await expect
      .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
      .toEqual([]);
    const clickPt = await page.evaluate(
      (id) => window.__BAC__!.screenPoint(id)!,
      shieldedId,
    );
    await page.mouse.click(clickPt.x, clickPt.y);
    await expect
      .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
      .toEqual([shieldedId]);
  }

  expect(errors).toEqual([]);
});
