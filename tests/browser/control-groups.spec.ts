import { expect, test, type Page } from "@playwright/test";
import { restartFromPause } from "./match-controls";

const selected = (page: Page) =>
  page.evaluate(() => [...window.__BAC__!.snapshot().selected].sort());
const message = (page: Page) => page.locator("#message");

test("control groups save, recall, replace, clear, and reset with the match", async ({
  page,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  const soldiers = await page.evaluate(() =>
    window
      .__BAC__!.snapshot()
      .state.entities.filter((e) => e.owner === 0 && e.kind === "soldier")
      .map((e) => e.id)
      .sort(),
  );
  expect(soldiers).toHaveLength(3);
  const [first, second] = soldiers as [number, number, number];

  // Shift+1 saves the current selection; the bar shows the group and count.
  await expect(page.locator("#control-groups")).toBeHidden();
  await page.getByRole("button", { name: "Select combat units" }).click();
  await page.keyboard.press("Shift+Digit1");
  await expect(message(page)).toHaveText("Group 1 set: 3 units.");
  const groupOne = page.locator("#control-group-1");
  await expect(groupOne).toBeVisible();
  await expect(groupOne).toHaveAttribute("aria-label", /3 Sentinels/);
  await expect(groupOne).toHaveAttribute("aria-pressed", "true");

  // 1 restores exactly that selection after it changes.
  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);
  await expect(groupOne).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Digit1");
  await expect.poll(() => selected(page)).toEqual(soldiers);
  await expect(message(page)).toHaveText("Group 1 selected: 3 units.");

  // Saving again replaces the group.
  const firstPoint = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    first,
  );
  await page.mouse.click(firstPoint.x, firstPoint.y);
  await expect.poll(() => selected(page)).toEqual([first]);
  await page.keyboard.press("Shift+Digit1");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Digit1");
  await expect.poll(() => selected(page)).toEqual([first]);

  // Adding: recall, Shift-click another unit, save again.
  const secondPoint = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    second,
  );
  await page.keyboard.down("Shift");
  await page.mouse.click(secondPoint.x, secondPoint.y);
  await page.keyboard.up("Shift");
  await page.keyboard.press("Shift+Digit1");
  await expect(groupOne.locator("strong")).toHaveText("2");

  // Clicking a group in the bar selects it too.
  await page.keyboard.press("Escape");
  // Confirm the selection cleared before clicking.
  await expect.poll(() => selected(page)).toEqual([]);
  await groupOne.click();
  await expect.poll(() => selected(page)).toEqual([first, second].sort());

  // The headquarters can be grouped; an empty selection clears a group.
  await page.getByRole("button", { name: /Headquarters/ }).click();
  await page.keyboard.press("Shift+Digit2");
  await expect(page.locator("#control-group-2")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Digit2");
  await expect.poll(() => selected(page)).toEqual([1]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+Digit2");
  await expect(message(page)).toHaveText("Group 2 cleared.");
  await expect(page.locator("#control-group-2")).toBeHidden();
  await page.keyboard.press("Digit2");
  await expect.poll(() => selected(page)).toEqual([]);
  await expect(message(page)).toHaveText(/^Group 2 is empty\./);

  // A destroyed unit drops out of its group. The test marks one destroyed;
  // the simulation removes it on its next tick, as after real combat.
  await page.evaluate(async (id) => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    view.state.entities.find((e: { id: number }) => e.id === id).health = 0;
  }, second);
  await page.waitForFunction(
    (id) => !window.__BAC__!.snapshot().state.entities.some((e) => e.id === id),
    second,
  );
  await page.keyboard.press("Digit1");
  await expect.poll(() => selected(page)).toEqual([first]);
  await expect(groupOne.locator("strong")).toHaveText("1");

  // Keys do nothing while paused.
  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.keyboard.press("Digit1");
  await expect.poll(() => selected(page)).toEqual([]);

  // Restarting removes every group.
  await restartFromPause(page);
  await expect(page.locator("#control-groups")).toBeHidden();
  await page.keyboard.press("Digit1");
  await expect.poll(() => selected(page)).toEqual([]);
  await expect(message(page)).toHaveText(/^Group 1 is empty\./);
  expect(errors).toEqual([]);
});

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

/** Names every pair of battlefield controls whose boxes intersect. */
async function overlappingControls(page: Page): Promise<string[]> {
  const controls: Record<string, string> = {
    headquarters: "#home",
    minimap: ".minimap-panel",
    pause: "#paused-banner",
  };
  for (let slot = 1; slot <= 9; slot++)
    controls[`group ${slot}`] = `#control-group-${slot}`;
  const battlefield = (await page.locator(".battlefield").boundingBox())!;
  const sidebar = (await page.locator(".sidebar").boundingBox())!;
  const boxes: [string, Box][] = [];
  for (const [name, selector] of Object.entries(controls)) {
    const box = await page.locator(selector).boundingBox();
    expect(box, `${name} is displayed`).not.toBeNull();
    boxes.push([name, box!]);
  }
  const problems: string[] = [];
  boxes.forEach(([name, box], i) => {
    const container = name === "minimap" ? sidebar : battlefield;
    const containerName = name === "minimap" ? "sidebar" : "battlefield";
    if (
      box.x < container.x ||
      box.y < container.y ||
      box.x + box.width > container.x + container.width ||
      box.y + box.height > container.y + container.height
    )
      problems.push(`${name} leaves the ${containerName}`);
    for (const [other, otherBox] of boxes.slice(i + 1))
      if (overlaps(box, otherBox)) problems.push(`${name} overlaps ${other}`);
  });
  return problems;
}

test("the group bar keeps clear of other controls and follows the keyboard rules for clicks", async ({
  page,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));

  // Before the match starts there are no groups, and keys cannot make one.
  await page.keyboard.press("Shift+Digit1");
  await expect(page.locator("#control-groups")).toBeHidden();
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await expect(page.locator("#control-groups")).toBeHidden();

  // Fill all nine groups: the widest the bar can be.
  await page.getByRole("button", { name: "Select combat units" }).click();
  for (let slot = 1; slot <= 9; slot++) {
    await page.keyboard.press(`Shift+Digit${slot}`);
    await expect(message(page)).toHaveText(`Group ${slot} set: 3 units.`);
  }
  const soldiers = await selected(page);
  const groupOne = page.locator("#control-group-1");
  await expect(page.locator("#control-group-9")).toBeVisible();
  await expect(groupOne).toBeEnabled();

  // While paused: nothing overlaps, including the pause panel, at this
  // window size and at a narrower one; clicks are ignored like keys.
  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(await overlappingControls(page)).toEqual([]);
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 1024, height: 640 });
  expect(await overlappingControls(page)).toEqual([]);
  await page.setViewportSize(size);
  await expect(groupOne).toBeDisabled();
  await groupOne.dispatchEvent("click");
  await page.keyboard.press("Digit1");
  await expect.poll(() => selected(page)).toEqual([]);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(groupOne).toBeEnabled();

  // With the Field manual open the match is paused, so the same applies.
  await page.getByRole("button", { name: "How to play" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(groupOne).toBeDisabled();
  await page.keyboard.press("Digit1");
  await expect.poll(() => selected(page)).toEqual([]);
  await page.getByRole("button", { name: "Close field manual" }).click();

  // Running again: a click selects the group.
  await expect(groupOne).toBeEnabled();
  await groupOne.click();
  await expect.poll(() => selected(page)).toEqual(soldiers);
  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);

  // After the match ends, clicks and keys are ignored. The test ends the
  // match by removing the enemy headquarters, as its destruction would.
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    const enemy = view.state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 1 && e.kind === "headquarters",
    );
    enemy.health = 0;
  });
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect(groupOne).toBeDisabled();
  await groupOne.dispatchEvent("click");
  await page.keyboard.press("Digit1");
  await expect.poll(() => selected(page)).toEqual([]);

  // Playing again starts with no groups.
  await page.getByRole("button", { name: /Play again/ }).click();
  await expect(page.locator("#control-groups")).toBeHidden();
  expect(errors).toEqual([]);
});
