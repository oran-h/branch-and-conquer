import { expect, test } from "@playwright/test";

test("camera follows a unit and cancels on navigation", async ({ page }) => {
  test.setTimeout(60000);

  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  const follow = page.locator("#follow-unit");
  await expect(follow).toHaveText("Follow unit");
  await expect(follow).toHaveAccessibleName("Follow unit");

  // Tracking requires one selected friendly unit.
  await expect(follow).toBeDisabled();

  const unitId = await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ path)) as {
      view: {
        selected: number[];
        state: {
          entities: Array<{
            id: number;
            owner: number;
            kind: string;
            x: number;
            y: number;
          }>;
        };
      };
    };

    const unit = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    );
    if (!unit) throw new Error("No friendly Sentinel found");

    view.selected = [unit.id];
    return unit.id;
  });

  await expect(follow).toBeEnabled();
  await follow.click();
  await expect(follow).toHaveAttribute("aria-pressed", "true");
  await expect(follow).toHaveText("Follow unit");
  await expect(follow).toHaveAccessibleName("Follow unit");

  // Move the tracked unit to a deterministic location.
  await page.evaluate(async (id) => {
    const path = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ path)) as {
      view: {
        state: {
          entities: Array<{ id: number; x: number; y: number }>;
        };
      };
    };

    const unit = view.state.entities.find((e) => e.id === id)!;
    unit.x = 30000;
    unit.y = 24000;
  }, unitId);

  // The unit should remain near the screen center.
  await expect
    .poll(async () =>
      page.evaluate((id) => {
        const point = window.__BAC__!.screenPoint(id)!;
        const rect = document
          .querySelector("#game canvas")!
          .getBoundingClientRect();

        return Math.hypot(
          point.x - (rect.left + rect.width / 2),
          point.y - (rect.top + rect.height / 2),
        );
      }, unitId),
    )
    .toBeLessThan(60);

  // Fit map cancels follow mode.
  await page.locator("#fit-map").click();
  await expect(follow).toHaveAttribute("aria-pressed", "false");

  // Changing selection also cancels follow mode.
  await follow.click();
  await expect(follow).toHaveAttribute("aria-pressed", "true");

  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ path)) as {
      view: { selected: number[] };
    };
    view.selected = [];
  });

  await expect(follow).toHaveAttribute("aria-pressed", "false");
  await expect(follow).toBeDisabled();
});
