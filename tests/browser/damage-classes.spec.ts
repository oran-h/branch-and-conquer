import { mkdir } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";

// Armor and damage types (#146): players read each piece's weapon and armor
// class in the Almanac and in the selection panel, at both required sizes.

const dialog = (page: Page) => page.getByRole("dialog", { name: "Almanac" });
const card = (page: Page, kind: string) =>
  dialog(page).locator(`.almanac-card[data-kind="${kind}"]`);

/** Every stat row of a card as "label=value", in display order. */
async function rows(card: Locator): Promise<string[]> {
  return card
    .locator("dl div")
    .evaluateAll((items) =>
      items.map(
        (row) =>
          `${row.querySelector("dt")!.textContent}=${row.querySelector("dd")!.textContent}`,
      ),
    );
}

/** Native left click on an entity at its last drawn screen position. */
async function clickEntity(page: Page, id: number): Promise<void> {
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    id,
  );
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
}

/** Readable: rendered, inside the viewport, and at least `minFont` px. */
async function expectReadable(
  page: Page,
  target: Locator,
  minFont = 11,
): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  await expect(target).toBeVisible();
  const box = (await target.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.width).toBeGreaterThan(0);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  const fontSize = await target.evaluate((element) =>
    parseFloat(getComputedStyle(element).fontSize),
  );
  expect(fontSize).toBeGreaterThanOrEqual(minFont);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
});

test("the Almanac shows every piece's weapon and armor class and the Tank's counter", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page
    .getByRole("navigation", { name: "Main menu" })
    .getByRole("button", { name: "Almanac" })
    .click();
  await expect(dialog(page)).toBeVisible();

  const expected: Record<string, { weapon: string | null; armor: string }> = {
    soldier: { weapon: "Rifle", armor: "Light" },
    "shielded-sentinel": { weapon: "Rifle", armor: "Light" },
    medic: { weapon: "Rifle", armor: "Light" },
    harvester: { weapon: null, armor: "Light" },
    tank: { weapon: "Cannon", armor: "Heavy" },
    artillery: { weapon: "Cannon", armor: "Light" },
    turret: { weapon: "Rifle", armor: "Structure" },
    "sniper-tower": { weapon: "Cannon", armor: "Structure" },
    headquarters: { weapon: null, armor: "Structure" },
  };
  for (const [kind, classes] of Object.entries(expected)) {
    const shown = await rows(card(page, kind));
    const weapon = shown.filter((row) => /^Weapon/.test(row));
    const armor = shown.filter((row) => /^Armor/.test(row));
    expect({ kind, armor: armor.length }).toEqual({ kind, armor: 1 });
    expect(armor[0]).toContain(classes.armor);
    if (classes.weapon) {
      expect({ kind, weapon: weapon.length }).toEqual({ kind, weapon: 1 });
      expect(weapon[0]).toContain(classes.weapon);
    } else {
      // Unarmed pieces show no weapon class at all.
      expect({ kind, weapon }).toEqual({ kind, weapon: [] });
      const text = (await card(page, kind).textContent()) ?? "";
      expect(text).not.toMatch(/Rifle|Cannon/);
    }
  }

  // The Tank explains its counter: rifles do half damage to heavy armor.
  const tank = card(page, "tank");
  expect((await tank.textContent()) ?? "").toContain("50%");
  // Every armed card says its damage per shot is before armor, and the rifle
  // cards carry the counter from the weapon side too.
  for (const [kind, classes] of Object.entries(expected)) {
    const text = (await card(page, kind).textContent()) ?? "";
    if (classes.weapon)
      expect({ kind, text }).toMatchObject({
        kind,
        text: expect.stringContaining("before armor"),
      });
    if (classes.weapon === "Rifle")
      expect({ kind, text }).toMatchObject({
        kind,
        text: expect.stringContaining("50% against heavy armor"),
      });
    if (classes.weapon === "Cannon")
      expect({ kind, text }).toMatchObject({
        kind,
        text: expect.stringContaining("125% against heavy armor"),
      });
  }
  // The Tank fires a cannon and wears heavy armor: its card states each
  // percentage once.
  const tankText = (await tank.textContent()) ?? "";
  expect(tankText.split("125%").length - 1).toBe(1);

  // The class rows are readable on screen, opening "More stats" if needed.
  const more = tank.getByText("More stats");
  const armorRow = tank.locator("dl div", { hasText: /^Armor/ });
  if (!(await armorRow.isVisible())) await more.click();
  await expectReadable(page, armorRow);
  await expectReadable(page, tank.locator("dl div", { hasText: /^Weapon/ }));
  await expectReadable(page, tank.getByText(/50%/).first());
  await mkdir("output/playwright", { recursive: true });
  await page.screenshot({
    path: `output/playwright/damage-classes-almanac-${testInfo.project.name}.png`,
  });

  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  expect(errors).toEqual([]);
});

test("selecting one own Sentinel shows its weapon and armor next to its damage", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const initial = await page.evaluate(() => window.__BAC__!.snapshot().state);
  const soldierId = initial.entities.find(
    (e) => e.owner === 0 && e.kind === "soldier",
  )!.id;

  await clickEntity(page, soldierId);
  await expect(page.locator("#selection-title")).toHaveText("Sentinel");
  const damage = page.locator("#selection-damage");
  const classes = page.locator("#selection-classes");
  await expect(damage).toBeVisible();
  await expect(page.locator("#damage-value")).toHaveText(
    "13 / shot before armor",
  );
  // The shown damage is before armor (no per-target preview), so the panel
  // says so and the class row states what the rifle does to heavy armor.
  await expect(damage).toHaveAttribute("title", /before armor/i);
  await expect(classes).toBeVisible();
  await expect(page.locator("#classes-value")).toHaveText(
    "Rifle · Light armor · 50% vs heavy",
  );
  // The panel's stat rows use a compact type size; the class text must be
  // no smaller than the DAMAGE value it sits beside.
  const damageFont = await page
    .locator("#damage-value")
    .evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  await expectReadable(page, classes, damageFont);

  // Shown beside the DAMAGE row, not elsewhere on the panel.
  const damageBox = (await damage.boundingBox())!;
  const classesBox = (await classes.boundingBox())!;
  const gap = Math.max(
    classesBox.y - (damageBox.y + damageBox.height),
    damageBox.y - (classesBox.y + classesBox.height),
    0,
  );
  expect(gap).toBeLessThanOrEqual(24);

  // The text stays while the match is paused for a closer look.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(classes).toBeVisible();
  await expect(classes).toContainText("Rifle");
  await mkdir("output/playwright", { recursive: true });
  await page.screenshot({
    path: `output/playwright/damage-classes-selection-${testInfo.project.name}.png`,
  });
  expect(errors).toEqual([]);
});
