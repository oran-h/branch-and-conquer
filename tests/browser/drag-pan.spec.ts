import { expect, test, type Page } from "@playwright/test";

// Dragging the battlefield to pan (#557) at both sizes: a middle-button
// drag, or Alt + a left drag for trackpads, moves the camera with the
// pointer and never selects or orders anything. A pan ends when the
// pointer leaves the battlefield, and a plain left drag still box-selects.

const snapshot = (page: Page) =>
  page.evaluate(() => {
    const { state, selected } = window.__BAC__!.snapshot();
    return { selected, commands: state.commands.length };
  });
const hqOnScreen = (page: Page) =>
  page.evaluate(() => window.__BAC__!.screenPoint(1)!);

/** The centre of the battlefield canvas, away from the edge-scroll band. */
async function centre(page: Page) {
  const box = (await page.locator("#game canvas").boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

async function drag(
  page: Page,
  from: { x: number; y: number },
  by: { x: number; y: number },
  button: "left" | "middle",
  alt = false,
) {
  await page.mouse.move(from.x, from.y);
  if (alt) await page.keyboard.down("Alt");
  await page.mouse.down({ button });
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 8 });
  await page.mouse.up({ button });
  if (alt) await page.keyboard.up("Alt");
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#start-screen")).toBeHidden();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.waitForFunction(
    () => window.__BAC__!.viewDrawn(),
    {},
    {
      timeout: 5000,
    },
  );
});

for (const [name, button, alt] of [
  ["a middle-button drag", "middle", false],
  ["Alt + a left drag", "left", true],
] as const)
  test(`${name} pans the camera with the pointer and selects nothing`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const { x, y } = await centre(page);
    const before = await snapshot(page);
    const hq = await hqOnScreen(page);
    await drag(page, { x, y }, { x: -160, y: 60 }, button, alt);
    // The battlefield follows the pointer, so the headquarters moves with it.
    await expect
      .poll(async () => {
        const now = await hqOnScreen(page);
        return { dx: Math.round(now.x - hq.x), dy: Math.round(now.y - hq.y) };
      })
      .toEqual({ dx: -160, dy: 60 });
    expect(await snapshot(page)).toEqual(before);
    await expect(page.locator("#game canvas")).not.toHaveCSS(
      "cursor",
      "grabbing",
    );
    expect(errors).toEqual([]);
  });

test("the Field manual and camera guide explain the pan drag", async ({
  page,
}) => {
  await expect(page.locator(".camera-guide")).toContainText("ALT+DRAG");
  await expect(page.locator("#help-dialog")).toContainText(
    "Middle drag / Alt + drag",
  );
});

test("a pan ends when the pointer leaves the battlefield, and a plain drag still box-selects", async ({
  page,
}) => {
  const { x, y, box } = await centre(page);
  const hq = await hqOnScreen(page);
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x - 60, y, { steps: 4 });
  await expect
    .poll(async () => Math.round((await hqOnScreen(page)).x - hq.x))
    .toBe(-60);
  // Straight out over the sidebar, then back with the button still held:
  // nothing after leaving moves the camera.
  await page.mouse.move(box.x + box.width + 40, y);
  const left = await hqOnScreen(page);
  await page.mouse.move(x - 200, y, { steps: 4 });
  await page.mouse.up({ button: "middle" });
  // Give a stuck pan frames to show itself before comparing.
  await page.evaluate(() => new Promise((done) => setTimeout(done, 300)));
  const after = await hqOnScreen(page);
  expect({ x: after.x, y: after.y }).toEqual({ x: left.x, y: left.y });

  // A plain left drag around the starting Sentinels still selects them.
  const points = await page.evaluate(() =>
    [3, 4, 5].map((id) => window.__BAC__!.screenPoint(id)!),
  );
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  await page.mouse.move(Math.min(...xs) - 30, Math.min(...ys) - 30);
  await page.mouse.down();
  await page.mouse.move(Math.max(...xs) + 30, Math.max(...ys) + 30, {
    steps: 6,
  });
  await page.mouse.up();
  await expect
    .poll(async () => [...(await snapshot(page)).selected].sort())
    .toEqual([3, 4, 5]);
  const moved = await hqOnScreen(page);
  expect({ x: moved.x, y: moved.y }).toEqual({ x: after.x, y: after.y });
});
