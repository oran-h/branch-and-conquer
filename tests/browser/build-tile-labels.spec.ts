import { expect, test } from "@playwright/test";
import {
  CONSTRUCTIBLE_KINDS,
  DEFINITIONS,
} from "../../packages/content/src/index";

// #663: in the Buildings tab the "Build …" titles ran nearly edge to edge, so
// neighbouring titles read as one line ("Build Iron Dome Build Refinery"), and
// the build time was too small to read. The tab already says what the tiles
// do, so each tile shows only the building's name, keeps clear space inside
// its own tile, and uses a readable cost and time size, at both desktop sizes.
// The grid may scroll (fitting every row without a scrollbar is #666), but
// each tile, once scrolled into view, must show its whole title, cost and time
// inside the tile and inside the visible grid.

/** Clear space each title keeps from its tile's left and right edges. */
const MIN_SIDE_CLEARANCE = 8;
/** Smallest readable size for the cost and time footer. */
const MIN_META_FONT_PX = 11;
const TILES = "#production-group-body-buildings .build-button:not([hidden])";

test("build tiles keep titles apart and cost/time readable (#663)", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.locator("#production-group-toggle-buildings").click();
  await expect(page.locator("#build-iron-dome")).toBeVisible();
  // A visible minimap alert takes sidebar height of its own and squeezes the
  // panel; that is a separate layout problem, so it must not hide in this check.
  for (const alert of ["#supply-alert", "#attack-alert", "#base-blast-alert"])
    await expect(page.locator(alert), alert).toBeEmpty();

  const tiles = await page.evaluate(
    (selector) =>
      [...document.querySelectorAll<HTMLElement>(selector)].map((button) => {
        // Scroll the grid itself so this tile is in view, as a player would.
        button.scrollIntoView({ block: "nearest", behavior: "instant" });
        const body = document.getElementById(
          "production-group-body-buildings",
        )!;
        const bodyTop = body.getBoundingClientRect().top + body.clientTop;
        const box = (r: DOMRect) => ({
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
        });
        const title = button.querySelector("strong")!;
        // Measure the painted name: the last text node, not hidden helpers.
        const name = [...title.childNodes].filter(
          (node) => node.nodeType === Node.TEXT_NODE,
        );
        const range = document.createRange();
        range.selectNodeContents(name[name.length - 1]!);
        const lineHeight = parseFloat(getComputedStyle(title).lineHeight);
        const cost = button.querySelector<HTMLElement>(".unit-cost")!;
        const time = button.querySelector<HTMLElement>(".unit-time")!;
        return {
          id: button.id,
          grid: { top: bodyTop, bottom: bodyTop + body.clientHeight },
          visible: name[name.length - 1]!.textContent,
          // The verb is hidden from sight only; it stays in the accessible name.
          spoken: title.textContent,
          tile: box(button.getBoundingClientRect()),
          text: box(range.getBoundingClientRect()),
          lines: Math.round(range.getBoundingClientRect().height / lineHeight),
          meta: box(
            button.querySelector(".unit-meta")!.getBoundingClientRect(),
          ),
          cost: box(cost.getBoundingClientRect()),
          time: box(time.getBoundingClientRect()),
          costPx: parseFloat(getComputedStyle(cost).fontSize),
          timePx: parseFloat(getComputedStyle(time).fontSize),
        };
      }),
    TILES,
  );
  expect(tiles.map((t) => t.id)).toContain("build-iron-dome");
  expect(tiles.map((t) => t.id)).toContain("build-refinery");

  for (const t of tiles) {
    const kind = t.id.replace(
      /^build-/,
      "",
    ) as (typeof CONSTRUCTIBLE_KINDS)[number];
    expect(t.visible, t.id).toBe(DEFINITIONS[kind].name);
    expect(t.spoken, t.id).toBe(`Build ${DEFINITIONS[kind].name}`);
    // The title stays well inside its own tile, at most two lines, above the footer.
    expect(t.text.left - t.tile.left, t.id).toBeGreaterThanOrEqual(
      MIN_SIDE_CLEARANCE,
    );
    expect(t.tile.right - t.text.right, t.id).toBeGreaterThanOrEqual(
      MIN_SIDE_CLEARANCE,
    );
    expect(t.lines, t.id).toBeLessThanOrEqual(2);
    expect(t.text.top, t.id).toBeGreaterThanOrEqual(t.tile.top);
    expect(t.text.bottom, t.id).toBeLessThanOrEqual(t.meta.top + 0.5);

    // Cost and time are readable, inside the tile and never on top of each other.
    expect(t.costPx, t.id).toBeGreaterThanOrEqual(MIN_META_FONT_PX);
    expect(t.timePx, t.id).toBeGreaterThanOrEqual(MIN_META_FONT_PX);
    expect(t.cost.left, t.id).toBeGreaterThanOrEqual(t.tile.left);
    expect(t.time.right, t.id).toBeLessThanOrEqual(t.tile.right);
    expect(t.cost.right, t.id).toBeLessThanOrEqual(t.time.left);
    expect(t.meta.bottom, t.id).toBeLessThanOrEqual(t.tile.bottom);

    // Scrolled into view, the whole tile (so its title, cost and time) is
    // inside the grid's visible area, not cut off at its scroll edge.
    expect(t.tile.top, t.id).toBeGreaterThanOrEqual(t.grid.top - 0.5);
    expect(t.tile.bottom, t.id).toBeLessThanOrEqual(t.grid.bottom + 0.5);
    for (const part of [t.text, t.cost, t.time]) {
      expect(part.top, t.id).toBeGreaterThanOrEqual(t.grid.top - 0.5);
      expect(part.bottom, t.id).toBeLessThanOrEqual(t.grid.bottom + 0.5);
    }
  }
});

test("HQ tunnel control keeps the Buildings grid unclipped (#674)", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await expect(page.locator("#build-tunnel")).toBeVisible();
  await page.locator("#production-group-toggle-buildings").click();
  await expect(page.locator("#build-iron-dome")).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });

  const geometry = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>(".production-panel")!;
    const heading = panel.querySelector<HTMLElement>(".section-heading")!;
    const tunnel = document.getElementById("build-tunnel")!;
    const grid = document.getElementById("production-group-body-buildings")!;
    const panelBox = panel.getBoundingClientRect();
    const headingBox = heading.getBoundingClientRect();
    const tunnelBox = tunnel.getBoundingClientRect();
    const gridBox = grid.getBoundingClientRect();
    const visibleTop = Math.max(gridBox.top, panelBox.top);
    const visibleBottom = Math.min(gridBox.bottom, panelBox.bottom);
    return {
      heading: { top: headingBox.top, bottom: headingBox.bottom },
      tunnel: { top: tunnelBox.top, bottom: tunnelBox.bottom },
      gridHeight: grid.clientHeight,
      visibleGridHeight: Math.max(0, visibleBottom - visibleTop),
    };
  });

  // The contextual action shares the fixed heading row instead of inserting
  // another row that steals height from the production tiles.
  expect(geometry.tunnel.top).toBeGreaterThanOrEqual(
    geometry.heading.top - 0.5,
  );
  expect(geometry.tunnel.bottom).toBeLessThanOrEqual(
    geometry.heading.bottom + 0.5,
  );
  expect(geometry.visibleGridHeight).toBeGreaterThanOrEqual(
    geometry.gridHeight - 0.5,
  );

  // The compact action remains in native keyboard order immediately before
  // the existing batch controls and still toggles tunnel placement.
  await page.locator("#batch-1").focus();
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(
    "build-tunnel",
  );
  expect(
    await page
      .locator("#build-tunnel")
      .evaluate((button) => button.matches(":focus-visible")),
  ).toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.locator("#build-tunnel")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Enter");
  await expect(page.locator("#build-tunnel")).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  await page.screenshot({
    path: info.outputPath("hq-buildings-tunnel-control.png"),
    animations: "disabled",
  });
});
