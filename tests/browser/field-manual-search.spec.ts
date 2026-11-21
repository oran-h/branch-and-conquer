import { expect, test, type Page } from "@playwright/test";
import { AIRSTRIKE_COST, AIRSTRIKE_DAMAGE } from "../../packages/content/src";

const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Find a control" });
const terms = (page: Page) => page.locator("#manual-controls dt:visible");
const descriptions = (page: Page) =>
  page.locator("#manual-controls dd:visible");

async function openFromMenu(page: Page) {
  await page.goto("/");
  await page.locator("#menu-help").click();
}

test("a label search ignores case and outer whitespace without separating paired instructions", async ({
  page,
}) => {
  await openFromMenu(page);
  await search(page).fill("  wAsD  ");
  const dialog = page.getByRole("dialog", { name: "Field manual" });
  await expect(dialog.getByRole("heading", { name: "Controls" })).toBeVisible();
  await expect(dialog.getByRole("status")).toHaveText(/^1 of \d+ controls$/);
  await expect(terms(page)).toHaveText(["WASD / arrows"]);
  await expect(descriptions(page)).toHaveText(["Pan the camera"]);
});

test("an action that only appears in an explanation returns its mouse gesture", async ({
  page,
}) => {
  await openFromMenu(page);
  await search(page).fill("escort");
  await expect(terms(page)).toHaveText(["Right click a friendly Harvester"]);
  await expect(descriptions(page)).toHaveText([
    "Escort it with selected combat units along its route",
  ]);
});

test("search finds the camera return and zoom controls from main", async ({
  page,
}) => {
  await openFromMenu(page);
  await search(page).fill("return to the view");
  await expect(terms(page)).toHaveText(["B"]);
  await expect(descriptions(page)).toHaveText([
    "Return to the view you left with H or the Headquarters button",
  ]);
  await search(page).fill("mouse pointer");
  await expect(terms(page)).toHaveText(["Mouse wheel / H"]);
  await search(page).fill("fit map");
  await expect(terms(page)).toHaveText(["Camera controls above the minimap"]);
  await expect(descriptions(page)).toContainText(
    "Fit map shows the whole battlefield",
  );
});

test("the sidebar action names lead to the attack-move and rally gestures", async ({
  page,
}) => {
  await openFromMenu(page);
  await search(page).fill("attack move");
  await expect(terms(page)).toHaveText(["E, then click"]);
  await search(page).fill("set the rally point");
  await expect(terms(page)).toHaveText(["Headquarters + right click"]);
});

test("search includes movement bindings, live spotting and Airstrike values", async ({
  page,
}) => {
  await openFromMenu(page);
  await search(page).fill("waypoints");
  await expect(terms(page)).toHaveText(["Shift + right click ground"]);
  await search(page).fill("double-click unit");
  await expect(descriptions(page)).toHaveText([
    "Select all visible units of the same type",
  ]);
  await search(page).fill("without moving the camera");
  await expect(terms(page)).toHaveText(["Right click minimap"]);
  await search(page).fill("currently sees them");
  await expect(terms(page)).toHaveText(["Artillery"]);
  await search(page).fill("airstrike");
  await expect(terms(page)).toHaveText(["Headquarters → Airstrike"]);
  await expect(descriptions(page)).toContainText(
    `spend ${AIRSTRIKE_COST} credits`,
  );
  await expect(descriptions(page)).toContainText(
    `Each hit deals ${AIRSTRIKE_DAMAGE} damage`,
  );
});

test("search finds headquarters production, army selection and weapon research", async ({
  page,
}) => {
  await openFromMenu(page);
  for (const [query, binding] of [
    ["Queue a Sentinel", "Headquarters + R"],
    ["Queue a Tank", "Headquarters + T"],
    ["Queue a Harvester", "Headquarters + C"],
    ["Select all combat units", "G"],
    ["alongside production", "Headquarters → Sentinel Weapons"],
  ] as const) {
    await search(page).fill(query);
    await expect(terms(page)).toHaveText([binding]);
  }
});

test("search finds unit and gameplay entries from main", async ({ page }) => {
  await openFromMenu(page);
  for (const title of ["Tank", "Shielded Sentinel", "Artillery", "Sell"]) {
    await search(page).fill(title);
    await expect(
      terms(page).filter({ hasText: new RegExp(`^${title}$`) }),
    ).toBeVisible();
  }
});

test("an Escape delivered while composing text does not dismiss the manual", async ({
  page,
}) => {
  await openFromMenu(page);
  await search(page).focus();
  const session = await page.context().newCDPSession(page);
  await session.send("Input.imeSetComposition", {
    text: "に",
    selectionStart: 1,
    selectionEnd: 1,
  });
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Field manual" }),
  ).toBeVisible();
  // End the simulated composition before sending an ordinary Escape.
  await session.send("Input.imeSetComposition", {
    text: "",
    selectionStart: 0,
    selectionEnd: 0,
  });
  await page.keyboard.press("Escape");
  await expect(page.locator("#help-dialog")).toBeHidden();
  await expect(page.locator("#menu-help")).toBeFocused();
  await session.detach();
});

test("no results keeps build, report links and downloadable diagnostics available", async ({
  page,
}) => {
  await openFromMenu(page);
  const original = await terms(page).allTextContents();
  await search(page).fill("no such shortcut");
  await expect(terms(page)).toHaveCount(0);
  await expect(descriptions(page)).toHaveCount(0);
  await expect(page.getByRole("dialog").getByRole("status")).toContainText(
    "No matching controls",
  );
  await expect(page.locator("#build-version")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Report a bug" }),
  ).toHaveAttribute("href", /template=bug.yml/);
  await expect(
    page.getByRole("link", { name: "Suggest an improvement" }),
  ).toHaveAttribute("href", /template=idea.yml/);
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download diagnostics" }).click();
  expect((await downloaded).suggestedFilename()).toMatch(/\.json$/);
  await search(page).fill("   ");
  await expect(terms(page)).toHaveText(original);
  await expect(page.getByRole("dialog").getByRole("status")).toBeEmpty();
});

test("keyboard users can edit, clear repeatedly, dismiss and reopen with all entries", async ({
  page,
}) => {
  await page.goto("/");
  const opener = page.locator("#menu-help");
  await opener.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Field manual" });
  const original = await terms(page).allTextContents();
  await expect(
    dialog.getByRole("button", { name: "Close field manual" }),
  ).toBeFocused();
  await search(page).focus();
  for (const query of ["escort", "turret"]) {
    await page.keyboard.type(query);
    await page.keyboard.press("Enter");
    await expect(search(page)).toHaveValue(query);
    await page.keyboard.press("Tab");
    await expect(
      dialog.getByRole("button", { name: "Clear", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Space");
    await expect(search(page)).toBeFocused();
    await expect(search(page)).toHaveValue("");
    await expect(terms(page)).toHaveText(original);
  }
  await page.keyboard.type("escort");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(search(page)).toHaveValue("");
  await expect(terms(page)).toHaveText(original);
});

test("editing in the manual isolates battlefield shortcuts and restores the opener", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: "Select combat units" }).click();
  await page.locator("#minimap").click({ position: { x: 85, y: 40 } });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.locator("#help").click();
  const match = () =>
    page.evaluate(() => {
      const { state, selected } = window.__BAC__!.snapshot();
      return {
        tick: state.tick,
        selected,
        camera: window.__BAC__!.screenPoint(1),
        commands: state.commands,
      };
    });
  const before = await match();
  expect(before.selected.length).toBeGreaterThan(0);
  const mode = await page.locator("#attack-move").getAttribute("aria-pressed");
  await search(page).click();
  await page.keyboard.type("wasd e x h 1");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  await expect(search(page)).toHaveValue("wasd e x h1");
  expect(await match()).toEqual(before);
  expect(await page.locator("#attack-move").getAttribute("aria-pressed")).toBe(
    mode,
  );
  await page.keyboard.press("Escape");
  await expect(page.locator("#help")).toBeFocused();
  expect((await match()).selected).toEqual(before.selected);
});

test("closing the manual resumes play and allows a real production order", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const opener = page.locator("#help");
  await opener.click();
  await expect(page.locator("#pause")).toHaveText(/^Resume/);
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await expect(page.locator("#pause")).toHaveText(/^Pause/);
  await expect(page.locator("#paused-banner")).toBeHidden();

  await page.locator("#produce-soldier").click();
  await expect(page.locator("#message")).toHaveText("Order acknowledged.");
  await expect(page.locator("#queue .queue-item strong")).toHaveText(
    "Sentinel",
  );
});

test("closing the manual keeps a previously paused match paused", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const tick = await page.evaluate(() => window.__BAC__!.snapshot().state.tick);
  await page.locator("#help").click();
  await search(page).fill("stop");
  await page.getByRole("button", { name: "Close field manual" }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state.tick)).toBe(
    tick,
  );
});
