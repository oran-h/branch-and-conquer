import { expect, test, type Page } from "@playwright/test";

async function tilePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([tx, ty]) => {
      const game = window.__BAC__!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!;
      const b = s.entities.find((e) => e.id === 3)!;
      const pa = game.screenPoint(1)!;
      const pb = game.screenPoint(3)!;
      const sx = (pb.x - pa.x) / (b.x - a.x);
      const sy = (pb.y - pa.y) / (b.y - a.y);
      return {
        x: pa.x + ((tx! + 0.5) * 1000 - a.x) * sx,
        y: pa.y + ((ty! + 0.5) * 1000 - a.y) * sy,
      };
    },
    [tileX, tileY],
  );
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(
    () => window.__BAC__!.viewDrawn(),
    {},
    { timeout: 5000 },
  );
});

test("displays terrain and vantage status badges and unlocks forward turret construction on a captured hill", async ({
  page,
}) => {
  // 1. Select Sentinel #3 on plain ground: terrain badge is hidden
  const sentinelPt = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(sentinelPt.x, sentinelPt.y);
  await expect(page.locator("#selection-title")).toHaveText("Sentinel");
  await expect(page.locator("#selection-terrain")).toBeHidden();

  // Pan camera so South Flank Ridge (25..27, 35..37) and Valley (31, 41) are in view
  const miniBox = (await page.locator("#minimap").boundingBox())!;
  await page.mouse.click(
    miniBox.x + (25.5 / 72) * miniBox.width,
    miniBox.y + (36.5 / 48) * miniBox.height,
  );
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  // 2. Right-click (27, 37) on the South Flank Ridge high ground (outside VP #5 control radius at (25, 36))
  const ridgeEdgePt = await tilePoint(page, 27, 37);
  await page.mouse.click(ridgeEdgePt.x, ridgeEdgePt.y, { button: "right" });
  await page.evaluate(() => window.__BAC__!.advance(420));
  await expect(page.locator("#selection-terrain")).toBeVisible();
  await expect(page.locator("#selection-terrain")).toContainText("HIGH GROUND");

  // 3. Right-click Vantage Point #5 at (25, 36) to capture it
  const vpPt = await tilePoint(page, 25, 36);
  await page.mouse.click(vpPt.x, vpPt.y, { button: "right" });
  await page.evaluate(() => window.__BAC__!.advance(120));
  await expect(page.locator("#selection-terrain")).toBeVisible();
  await expect(page.locator("#selection-terrain")).toContainText("VANTAGE");

  const mine = page.getByRole("button", { name: /Place mine/i });
  await expect(mine).toBeDisabled();
  await expect(mine).toHaveAttribute("title", "Too close to a vantage point.");
  await page.screenshot({ path: test.info().outputPath("vantage-mine.png") });

  // 4. Select HQ via H shortcut, click Build Turret, pan back to the captured hill, and place a forward Turret at (26, 36)
  await page.keyboard.press("h");
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const hqPt = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hqPt.x, hqPt.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.getByRole("button", { name: /Build Turret/ }).click();

  await page.mouse.click(
    miniBox.x + (25.5 / 72) * miniBox.width,
    miniBox.y + (36.5 / 48) * miniBox.height,
  );
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  const forwardSite = await tilePoint(page, 26, 36);
  await page.mouse.move(forwardSite.x, forwardSite.y);
  await page.mouse.click(forwardSite.x, forwardSite.y);

  await expect
    .poll(async () => {
      const s = await page.evaluate(() => window.__BAC__!.snapshot().state);
      return s.entities.some(
        (e) =>
          e.kind === "turret" &&
          e.owner === 0 &&
          Math.floor(e.x / 1000) === 26 &&
          Math.floor(e.y / 1000) === 36,
      );
    })
    .toBe(true);

  // 5. Select Sentinel #3 and right-click into the South Sunken Crystal Valley (31, 41) to verify VALLEY badge
  const s3Pt = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(s3Pt.x, s3Pt.y);
  const valleyPt = await tilePoint(page, 31, 41);
  await page.mouse.click(valleyPt.x, valleyPt.y, { button: "right" });
  await page.evaluate(() => window.__BAC__!.advance(280));
  await expect(page.locator("#selection-terrain")).toBeVisible();
  await expect(page.locator("#selection-terrain")).toContainText("VALLEY");

  await page.screenshot({
    path: test.info().outputPath("valley-selection.png"),
  });

  // 6. Field manual documents High ground & vantage points
  await page.locator("#help").click();
  await expect(page.locator("#help-dialog")).toContainText(
    "High ground & vantage points",
  );
});
