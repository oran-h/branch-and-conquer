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

for (const [name, button, alt, panMode] of [
  ["a middle-button drag", "middle", false, false],
  ["Alt + a left drag", "left", true, false],
  ["a left drag in Pan mode", "left", false, true],
] as const)
  test(`${name} pans the camera with the pointer and selects nothing`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    if (panMode) await page.getByRole("button", { name: "Pan mode" }).click();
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
    "Middle drag / Alt + drag / Pan mode",
  );
});

test("the Pan mode button toggles from the mouse and the keyboard (#679)", async ({
  page,
}) => {
  const pan = page
    .getByRole("group", { name: "Camera controls" })
    .getByRole("button", { name: "Pan mode", exact: true });
  await expect(pan).toHaveAttribute("aria-pressed", "false");
  await pan.click();
  await expect(pan).toHaveAttribute("aria-pressed", "true");
  await pan.click();
  await expect(pan).toHaveAttribute("aria-pressed", "false");
  await pan.focus();
  await page.keyboard.press("Enter");
  await expect(pan).toHaveAttribute("aria-pressed", "true");
  await expect(pan).toBeFocused();
  await page.keyboard.press("Space");
  await expect(pan).toHaveAttribute("aria-pressed", "false");
  // Space on the focused button toggles it instead of pausing the match.
  await expect(page.locator("#paused-banner")).toBeHidden();
});

test("in Pan mode a left click selects nothing and a right click still orders (#679)", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Pan mode" }).click();
  const sentinel = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(sentinel.x, sentinel.y);
  expect((await snapshot(page)).selected).toEqual([]);

  // Select with Pan mode off, then turn it on: right click still moves.
  await page.getByRole("button", { name: "Pan mode" }).click();
  await page.mouse.click(sentinel.x, sentinel.y);
  await expect.poll(async () => (await snapshot(page)).selected).toEqual([3]);
  await page.getByRole("button", { name: "Pan mode" }).click();
  const before = (await snapshot(page)).commands;
  await page.mouse.click(sentinel.x + 80, sentinel.y + 40, { button: "right" });
  await expect
    .poll(async () => (await snapshot(page)).commands)
    .toBeGreaterThan(before);
  expect((await snapshot(page)).selected).toEqual([3]);
});

test("Pan mode shows grab/grabbing cursors, exits on Escape without clearing selection, and stops on pause (#679)", async ({
  page,
}) => {
  const sentinel = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(sentinel.x, sentinel.y);
  await expect.poll(async () => (await snapshot(page)).selected).toEqual([3]);

  const pan = page.getByRole("button", { name: "Pan mode", exact: true });
  await pan.click();
  await expect(page.locator("#game canvas")).toHaveCSS("cursor", "grab");

  const { x, y } = await centre(page);
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "left" });
  await expect(page.locator("#game canvas")).toHaveCSS("cursor", "grabbing");

  // Pausing mid-drag ends the active drag and clears the grabbing cursor.
  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeVisible();
  await expect(page.locator("#game canvas")).not.toHaveCSS(
    "cursor",
    "grabbing",
  );
  await page.mouse.up({ button: "left" });
  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeHidden();
  await expect(page.locator("#game canvas")).toHaveCSS("cursor", "grab");

  // First Escape exits Pan mode without clearing selection; second Escape clears it.
  await page.keyboard.press("Escape");
  await expect(pan).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#game canvas")).not.toHaveCSS("cursor", "grab");
  expect((await snapshot(page)).selected).toEqual([3]);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await snapshot(page)).selected).toEqual([]);
});

test("Escape during an active held Pan-mode drag stops panning, clears grabbing, retains selection, and leaves normal controls working (#679)", async ({
  page,
}) => {
  const sentinel = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(sentinel.x, sentinel.y);
  await expect.poll(async () => (await snapshot(page)).selected).toEqual([3]);

  const pan = page.getByRole("button", { name: "Pan mode", exact: true });
  await pan.click();
  const { x, y } = await centre(page);
  const hqBefore = await hqOnScreen(page);

  await page.mouse.move(x, y);
  await page.mouse.down({ button: "left" });
  await page.mouse.move(x - 60, y, { steps: 4 });
  await expect
    .poll(async () => Math.round((await hqOnScreen(page)).x - hqBefore.x))
    .toBe(-60);
  await expect(page.locator("#game canvas")).toHaveCSS("cursor", "grabbing");

  // Press Escape while still holding the left button down.
  await page.keyboard.press("Escape");
  await expect(pan).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#game canvas")).not.toHaveCSS(
    "cursor",
    "grabbing",
  );
  await expect(page.locator("#game canvas")).not.toHaveCSS("cursor", "grab");
  expect((await snapshot(page)).selected).toEqual([3]);

  // Moving the still-held pointer must not pan the camera further.
  const hqAtEscape = await hqOnScreen(page);
  await page.mouse.move(x - 160, y, { steps: 4 });
  await page.evaluate(() => new Promise((done) => setTimeout(done, 150)));
  const hqAfterMove = await hqOnScreen(page);
  expect({
    x: Math.round(hqAfterMove.x),
    y: Math.round(hqAfterMove.y),
  }).toEqual({
    x: Math.round(hqAtEscape.x),
    y: Math.round(hqAtEscape.y),
  });

  // Release and verify ordinary selection and right-click orders still work.
  await page.mouse.up({ button: "left" });
  // After the pan, an offset near the Sentinel can land on HQ or the unit.
  // Click open ground from the canvas centre, same idea as the Attack-move case.
  await page.mouse.click(x - 400, y + 170, { button: "right" });
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          window
            .__BAC__!.snapshot()
            .state.entities.find((unit) => unit.id === 3)?.order.type,
      ),
    )
    .toBe("move");
});

test("Attack move ends a held Pan-mode drag without losing selection (#679)", async ({
  page,
}) => {
  const sentinel = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(sentinel.x, sentinel.y);
  await expect.poll(async () => (await snapshot(page)).selected).toEqual([3]);
  const pan = page.getByRole("button", { name: "Pan mode", exact: true });
  await pan.click();
  const { x, y } = await centre(page);
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "left" });
  await page.mouse.move(x - 60, y, { steps: 4 });
  await expect(page.locator("#game canvas")).toHaveCSS("cursor", "grabbing");
  await page.keyboard.press("e");
  await expect(pan).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#attack-move")).toHaveClass(/active/);
  await expect(page.locator("#game canvas")).not.toHaveCSS(
    "cursor",
    "grabbing",
  );
  await expect(page.locator("#game canvas")).not.toHaveCSS("cursor", "grab");
  expect((await snapshot(page)).selected).toEqual([3]);
  const stopped = await hqOnScreen(page);
  await page.mouse.move(x - 150, y, { steps: 4 });
  await page.evaluate(() => new Promise((done) => setTimeout(done, 150)));
  expect(await hqOnScreen(page)).toEqual(stopped);
  await page.mouse.up({ button: "left" });
  // Main's wider start camera can place the old click over our Headquarters,
  // which consumes the armed click instead of issuing a ground order.
  await page.mouse.click(x - 400, y + 170);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { state } = window.__BAC__!.snapshot();
        return state.entities.find((unit) => unit.id === 3)?.order.type;
      }),
    )
    .toBe("attack-move");
  await expect(page.locator("#attack-move")).not.toHaveClass(/active/);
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
