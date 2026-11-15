import { expect, test, type Page } from "@playwright/test";
import {
  BUILD_RADIUS_TILES,
  CONSTRUCTIBLE_KINDS,
  DEFINITIONS,
  FOOTPRINT,
  HARVEST_AMOUNT,
  HARVEST_CAPACITY,
  HARVEST_TICKS,
} from "../../packages/content/src";
import { TICKS_PER_SECOND, TILE } from "../../packages/shared/src";
import { almanacEntries } from "../../apps/web/src/ui/almanac-data";

const dialog = (page: Page) => page.getByRole("dialog", { name: "Almanac" });
const card = (page: Page, kind: string) =>
  dialog(page).locator(`.almanac-card[data-kind="${kind}"]`);

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
});

test("lists every troop and building with stats taken from the game data", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page
    .getByRole("navigation", { name: "Main menu" })
    .getByRole("button", { name: "Almanac" })
    .click();
  await expect(dialog(page)).toBeVisible();

  // The dialog is static once open, so read every card in one page call and
  // compare here: dozens of separate locator round trips to a page that is
  // also rendering the battlefield exceeded the maintainer's 30 s budget.
  // Portraits are drawn from the battlefield artwork once it has loaded.
  await expect(
    dialog(page).locator(".almanac-portrait canvas[hidden]"),
  ).toHaveCount(0);
  const cards = await dialog(page)
    .locator(".almanac-card")
    .evaluateAll((items) =>
      items.map((item) => ({
        kind: item.getAttribute("data-kind")!,
        group: item.closest("section")?.querySelector("h3")?.textContent ?? "",
        name: item.querySelector("h3,h4,[role=heading]")?.textContent ?? "",
        role: item.querySelector(".almanac-role")?.textContent ?? "",
        rows: [...item.querySelectorAll("dl div")].map(
          (row) =>
            `${row.querySelector("dt")!.textContent}=${row.querySelector("dd")!.textContent}`,
        ),
        text: item.textContent ?? "",
        headline: item.querySelector(".almanac-headline")?.textContent ?? "",
        details: item.querySelector(".almanac-details")?.textContent ?? "",
        portrait: (() => {
          const canvas = item.querySelector("canvas");
          return !!canvas && !canvas.hidden && canvas.width > 0;
        })(),
      })),
    );
  const byKind = new Map(cards.map((c) => [c.kind, c]));

  // Every kind in the game appears once, in its group, with the derived values.
  const entries = almanacEntries();
  expect(entries.map((e) => e.kind).sort()).toEqual(
    Object.keys(DEFINITIONS).sort(),
  );
  expect(cards.map((c) => c.kind).sort()).toEqual(
    entries.map((e) => e.kind).sort(),
  );
  for (const entry of entries) {
    const shown = byKind.get(entry.kind)!;
    expect(shown.name).toBe(entry.name);
    expect(shown.role).toBe(entry.role);
    expect(shown.group).toBe(entry.group);
    expect(shown.rows).toEqual(
      [...entry.headline, ...entry.details].map((s) => `${s.label}=${s.value}`),
    );
  }

  // Independent of the almanac's own code: every expected value is computed
  // here from the content definitions and rules, so changing a stat in
  // packages/content updates the almanac and this test together, while a
  // hard-coded number in the almanac would fail.
  const decimal = (value: number) =>
    Number.isInteger(value) ? String(value) : value.toFixed(1);
  for (const [kind, def] of Object.entries(DEFINITIONS)) {
    const { headline, details, text } = byKind.get(kind)!;
    expect(headline).toContain(`Health${def.health}`);
    if (def.cost > 0) expect(headline).toContain(`Cost◆ ${def.cost}`);
    else expect(text).not.toContain("Cost");
    if (def.damage > 0) {
      expect(headline).toContain(
        `Damage / s${decimal((def.damage * TICKS_PER_SECOND) / def.cooldown)}`,
      );
      expect(headline).toContain(`Range${decimal(def.range / TILE)} tiles`);
      expect(details).toContain(`Damage per shot${def.damage}`);
      expect(details).toContain(
        `Time between shots${decimal(def.cooldown / TICKS_PER_SECOND)} s`,
      );
    } else {
      // Units without a weapon never show zero combat figures.
      expect(text).not.toContain("Damage");
    }
    if (def.category === "unit") {
      expect(details).toContain(
        `Speed${decimal((def.speed * TICKS_PER_SECOND) / TILE)} tiles / s`,
      );
      expect(details).toContain(
        `Build time${decimal(def.buildTicks / TICKS_PER_SECOND)} s`,
      );
    }
    if (def.behavior === "harvest") {
      // An economic unit shows its income from the harvesting rules.
      expect(headline).toContain(`Load${HARVEST_CAPACITY}`);
      expect(headline).toContain(
        `Gather rate${decimal((HARVEST_AMOUNT * TICKS_PER_SECOND) / HARVEST_TICKS)}/s`,
      );
      // It explains that travel and delivery are not in the gather rate.
      expect(text).toContain("Travel and delivery");
    }
    if (def.category === "building") {
      // Every building shows the square of tiles it blocks.
      const side = FOOTPRINT[kind as keyof typeof FOOTPRINT] * 2 + 1;
      expect(details).toContain(
        `Footprint${side === 1 ? "1 tile" : `${side}×${side} tiles`}`,
      );
    } else {
      expect(text).not.toContain("Footprint");
    }
    if ((CONSTRUCTIBLE_KINDS as string[]).includes(kind)) {
      // Buildings players place say how far from the headquarters they go.
      expect(details).toContain(`Build radius${BUILD_RADIUS_TILES} tiles`);
      expect(text).toContain(`within ${BUILD_RADIUS_TILES} tiles`);
    } else {
      expect(text).not.toContain("Build radius");
    }
  }

  // Portraits use the battlefield artwork.
  for (const entry of entries)
    expect(byKind.get(entry.kind)!.portrait).toBe(true);

  // "More stats" really opens: the extra figures become visible on a click.
  const armed = entries.find((e) => DEFINITIONS[e.kind].damage > 0)!;
  const extra = card(page, armed.kind).locator(".almanac-details");
  await expect(extra).toBeHidden();
  await card(page, armed.kind).getByText("More stats").click();
  await expect(extra).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(
    page.getByRole("navigation", { name: "Main menu" }),
  ).toBeVisible();
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state.tick)).toBe(
    0,
  );
  expect(errors).toEqual([]);
});
