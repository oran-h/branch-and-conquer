import { expect, test, type Page } from "@playwright/test";
import {
  MINE_DAMAGE,
  BUILD_RADIUS_TILES,
  PORT_RADIUS_TILES,
  buildRadius,
  CONSTRUCTIBLE_KINDS,
  ANTI_TANK_DRONE_IMPACT_FRACTION,
  DRONE_INFANTRY_IMPACT,
  DEFINITIONS,
  FOOTPRINT,
  HARVEST_AMOUNT,
  HARVEST_CAPACITY,
  HARVEST_TICKS,
  isHarvester,
  REFINERY_RADIUS_TILES,
  TUNNEL_BUILD_TICKS_PER_TILE,
  TUNNEL_TILE_COST,
} from "../../packages/content/src";
import {
  TICKS_PER_SECOND,
  TILE,
  type EntityKind,
} from "../../packages/shared/src";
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
  // also rendering the battlefield exceeded the maintainer's previous 30 s budget.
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
    expect(details).toContain(`Sight${decimal(def.vision / TILE)} tiles`);
    if (def.shield > 0) expect(headline).toContain(`Shield${def.shield}`);
    else expect(headline).not.toContain("Shield");
    if (kind === "tunnel-entrance") {
      expect(headline).toContain(
        `Cost${TUNNEL_TILE_COST} credits / underground block`,
      );
      expect(details).toContain(
        `Build time${decimal(TUNNEL_BUILD_TICKS_PER_TILE / TICKS_PER_SECOND)} s / underground block`,
      );
    } else if (def.cost > 0) {
      // Harvest units escalate in price (#278), so their headline is the base.
      expect(headline).toContain(
        `${isHarvester(kind as EntityKind) ? "Base cost" : "Cost"}◆ ${def.cost}`,
      );
    } else {
      expect(headline).not.toContain("Cost");
    }
    if (def.behavior === "intercept") {
      expect(headline).not.toContain("No attack");
      expect(headline).toContain(
        `Impact damage${ANTI_TANK_DRONE_IMPACT_FRACTION * 100}% of Tank max health`,
      );
      expect(headline).toContain(
        `Infantry impact${DRONE_INFANTRY_IMPACT.directFraction * 100}% max health`,
      );
      expect(details).toContain(
        `Infantry splash${DRONE_INFANTRY_IMPACT.splashFraction * 100}% max health each, up to ${DRONE_INFANTRY_IMPACT.maxNeighbors} additional enemies`,
      );
      expect(text).toContain("including diagonals");
      expect(text).not.toContain("Damage / s");
      expect(details).not.toContain("Time between shots");
    } else if (def.damage > 0) {
      expect(headline).toContain(
        `Damage / s${decimal((def.damage * TICKS_PER_SECOND) / def.cooldown)}`,
      );
      expect(headline).toContain(`Range${decimal(def.range / TILE)} tiles`);
      expect(headline).toContain(`Base damage per shot${def.damage}`);
      expect(details).toContain(
        `Time between shots${decimal(def.cooldown / TICKS_PER_SECOND)} s`,
      );
    } else {
      // Units without a weapon never show zero combat figures.
      expect(headline).toContain("Base damage per shotNo attack");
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
      expect(headline).toContain(
        `Load${def.cargoCapacity ?? HARVEST_CAPACITY}`,
      );
      expect(headline).toContain(
        `Gather rate${decimal((HARVEST_AMOUNT * TICKS_PER_SECOND) / HARVEST_TICKS)}/s`,
      );
      // It explains that travel and delivery are not in the gather rate.
      expect(text).toContain("Travel to the nearest reachable drop-off");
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
    if (kind === "refinery") {
      expect(details).toContain(`Deposit radius${REFINERY_RADIUS_TILES} tiles`);
      expect(text).toContain("deposit runs dry");
    } else if ((CONSTRUCTIBLE_KINDS as string[]).includes(kind)) {
      // Buildings players place say how far from the headquarters they go:
      // a Port reaches farther, to find a river bank (#312).
      const radius = buildRadius(kind as keyof typeof DEFINITIONS);
      expect(radius).toBe(
        kind === "port" ? PORT_RADIUS_TILES : BUILD_RADIUS_TILES,
      );
      expect(details).toContain(`Build radius${radius} tiles`);
      expect(text).toContain(`within ${radius} tiles`);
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

test("opens from the pause panel and keeps the match paused when closed", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page
    .locator("#paused-banner")
    .getByRole("button", { name: "Almanac" })
    .click();
  await expect(dialog(page)).toBeVisible();
  const tick = await page.evaluate(() => window.__BAC__!.snapshot().state.tick);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state.tick)).toBe(
    tick,
  );
  await page.getByRole("button", { name: "Close almanac" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator("#paused-banner")).toBeVisible();
});

test("shows one piece's health and hit damage in the match and clears them for a group", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const soldier = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(soldier.x, soldier.y);
  const ability = page.locator("#selection-ability");
  const damage = page.locator("#selection-damage");
  const health = page.locator("#health-value");
  await expect(health).toHaveText(
    `${DEFINITIONS.soldier.health} / ${DEFINITIONS.soldier.health}`,
  );
  await expect(damage).toContainText(
    `${DEFINITIONS.soldier.damage} / shot before armor`,
  );
  await expect(ability).toHaveText(`Mine damage: ${MINE_DAMAGE}`);
  await expect(page.locator("#place-mine")).toBeVisible();
  await expect(page.locator("#produce-soldier")).toHaveAttribute(
    "title",
    `Produce Sentinel · ${DEFINITIONS.soldier.buildTicks / TICKS_PER_SECOND} sec training · Max health: ${DEFINITIONS.soldier.health} · Base damage per shot: ${DEFINITIONS.soldier.damage} · Mine damage: ${MINE_DAMAGE}`,
  );
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(damage).toContainText("No attack");
  await expect(ability).toContainText("Airstrike damage:");
  await expect(page.locator("#airstrike")).toBeVisible();
  await page.locator("#select-army").click();
  await expect(ability).toBeHidden();
  await expect(damage).toBeHidden();
  await expect(health).not.toHaveText("—");
});
