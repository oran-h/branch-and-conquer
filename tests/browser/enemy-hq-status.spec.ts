import { expect, test, type Page } from "@playwright/test";
import type { GameView } from "../../apps/web/src/game/session";
import { SCAN_TICKS } from "../../packages/content/src";
import {
  MIN_SIDEBAR_WIDTH,
  SIDEBAR_WIDTH_KEY,
} from "../../apps/web/src/ui/sidebar-width";

type Change = "explore" | "damage" | "destroy";

/** Changes the authoritative state the way the match would. */
const change = (page: Page, what: Change) =>
  page.evaluate(async (what) => {
    const viewPath = "/src/game/session.ts";
    const { view }: { view: GameView } = await import(
      /* @vite-ignore */ viewPath
    );
    const state = view.state;
    const hq = state.entities.find(
      (e) => e.owner === 1 && e.kind === "headquarters",
    )!;
    if (what === "explore") state.explored[0] = state.map.terrain.map(() => 1);
    if (what === "damage") hq.health = 1820;
    if (what === "destroy") {
      state.entities = state.entities.filter((e) => e !== hq);
      state.outcome = "blue";
    }
  }, what);

/** Rounded top/bottom/left/right of an element, in page pixels. */
const edges = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return {
      top: Math.round(box.top),
      bottom: Math.round(box.bottom),
      left: Math.round(box.left),
      right: Math.round(box.right),
    };
  });

/**
 * The Enemy HQ row sits inside the sidebar header beside BLUE COMMAND, never
 * overlapping or truncating either, and the header keeps its height.
 */
async function expectHeaderFits(page: Page) {
  const viewport = page.viewportSize()!;
  const header = await edges(page, ".sidebar-header");
  const label = await edges(page, ".sidebar-header .eyebrow");
  const hq = await edges(page, "#enemy-hq");
  // Inside the header, beside BLUE COMMAND, never overlapping it.
  expect(hq.top).toBeGreaterThanOrEqual(header.top);
  expect(hq.bottom).toBeLessThanOrEqual(header.bottom);
  expect(hq.left).toBeGreaterThanOrEqual(label.right);
  expect(hq.right).toBeLessThanOrEqual(header.right);
  // Neither label is truncated: BLUE COMMAND stays whole and so does the
  // value text shown now.
  for (const selector of [".sidebar-header .eyebrow", "#enemy-hq-value"])
    expect(
      await page
        .locator(selector)
        .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    ).toBe(true);
  await expect(page.locator(".sidebar-header .eyebrow")).toHaveText(
    "BLUE COMMAND",
  );
  // BLUE COMMAND stays on one line: a long value must not squeeze it into
  // wrapping, which the header's fixed height would otherwise hide.
  expect(
    await page.locator(".sidebar-header .eyebrow").evaluate((label) => {
      const range = document.createRange();
      range.selectNodeContents(label);
      const tops = [...range.getClientRects()].map((r) => Math.round(r.top));
      return new Set(tops).size;
    }),
  ).toBe(1);
  expect(hq.bottom).toBeLessThanOrEqual(viewport.height);
  // The header keeps its stylesheet height, so nothing below moves.
  expect(header.bottom - header.top).toBe(
    await page
      .locator(".sidebar-header")
      .evaluate((e) => Math.round(parseFloat(getComputedStyle(e).height))),
  );
  expect(await page.locator(".sidebar").evaluate((e) => e.scrollTop)).toBe(0);
}

test("sidebar header follows the observed enemy HQ: unknown → located → damaged → result", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();

  const row = page.locator("#enemy-hq");
  const value = page.locator("#enemy-hq-value");
  const fill = page.locator("#enemy-hq-fill");
  const shoot = (name: string) =>
    page
      .locator(".sidebar")
      .screenshot({ path: test.info().outputPath(`${name}.png`) });

  // Unknown: no number and no bar, even after hidden damage.
  await change(page, "damage");
  await expect(value).toHaveText("Not yet located");
  await expect(row).toHaveAttribute("data-status", "unknown");
  await expect(page.locator(".enemy-hq-track")).toHaveCSS(
    "visibility",
    "hidden",
  );
  // Assistive technology gets no meter, and so no value, while unknown.
  await expect(
    page.getByRole("meter", { name: "Enemy HQ health" }),
  ).toHaveCount(0);
  await shoot("unknown");

  // Located: the live value already taken, same as the battlefield label.
  await change(page, "explore");
  await expect(value).toHaveText("1,820 / 2,400");
  await expect(row).toHaveAttribute("data-status", "located");
  await expect(page.locator(".enemy-hq-track")).toHaveCSS(
    "visibility",
    "visible",
  );
  await expect
    .poll(() => fill.evaluate((e) => e.style.width))
    .toBe(`${Math.round((1820 / 2400) * 1000) / 10}%`);
  const meter = page.getByRole("meter", { name: "Enemy HQ health" });
  await expect(meter).toHaveAttribute("aria-valuenow", "1820");
  await expect(meter).toHaveAttribute("aria-valuemax", "2400");
  await expect(meter).toHaveAttribute("aria-valuetext", "1,820 / 2,400");
  await shoot("located-damaged");

  // Result: the final value, zero for a destroyed HQ.
  await change(page, "destroy");
  await expect(value).toHaveText("0 / 2,400");
  await expect(row).toHaveAttribute("data-status", "destroyed");
  await expect.poll(() => fill.evaluate((e) => e.style.width)).toBe("0%");
});

test("the Enemy HQ row sits in the sidebar header, visible and adding no height, with combat units or the headquarters selected", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();

  const fits = () => expectHeaderFits(page);

  // "Not yet located" first, then a located and damaged HQ. The longest
  // text, a last-seen value, is checked in the map scan test below.
  await expect(page.locator("#enemy-hq-value")).toHaveText("Not yet located");
  await fits();
  await change(page, "explore");
  await change(page, "damage");
  await expect(page.locator("#enemy-hq-value")).toHaveText("1,820 / 2,400");

  // Combat units selected.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await page.keyboard.press("g");
  await fits();

  // Headquarters selected with units queued (coordination request on #305).
  await page.evaluate(async () => {
    const viewPath = "/src/game/session.ts";
    const { view }: { view: GameView } = await import(
      /* @vite-ignore */ viewPath
    );
    view.state.players[0].credits = 5000;
  });
  await page.locator("#home").click();
  await page.locator("#production-group-toggle-buildings").click();
  await expect(page.locator("#build-sniper-tower")).toBeVisible();
  await page.locator("#production-group-toggle-infantry").click();
  for (let i = 0; i < 3; i++) await page.locator("#produce-soldier").click();
  await expect(page.locator("#queue-count")).not.toHaveText("0 / 5");
  await page.getByRole("button", { name: /^Pause/ }).click();
  // Clicking the lower production tiles scrolls the panel to reach them, as it
  // would for a player; the header row is checked from the panel's top.
  await page.locator(".sidebar").evaluate((e) => (e.scrollTop = 0));
  await fits();
  await page
    .locator(".sidebar")
    .screenshot({ path: test.info().outputPath("hq-selected-queue.png") });
});

test("after a map scan ends the HQ stays shown as last seen, fitting the header (#765)", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();

  const row = page.locator("#enemy-hq");
  const value = page.locator("#enemy-hq-value");
  const meter = page.getByRole("meter", { name: "Enemy HQ health" });
  const shoot = (name: string) =>
    page
      .locator(".sidebar")
      .screenshot({ path: test.info().outputPath(`${name}.png`) });
  const advance = (ticks: number) =>
    page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);
  /** Sets the HQ's authoritative health, hidden or not. */
  const setHqHealth = (health: number) =>
    page.evaluate(async (health) => {
      const viewPath = "/src/game/session.ts";
      const { view }: { view: GameView } = await import(
        /* @vite-ignore */ viewPath
      );
      view.state.entities.find(
        (e) => e.owner === 1 && e.kind === "headquarters",
      )!.health = health;
    }, health);

  // A scan, recorded exactly as the `scan` command records it.
  await page.evaluate(async (ticks) => {
    const viewPath = "/src/game/session.ts";
    const { view }: { view: GameView } = await import(
      /* @vite-ignore */ viewPath
    );
    view.state.players[0].scanUntil = view.state.tick + ticks;
  }, SCAN_TICKS);
  await advance(1);
  await expect(value).toHaveText("2,400 / 2,400");
  await expect(row).toHaveAttribute("data-status", "located");

  // The scan ends: the fog returns, the panel remembers what it showed.
  await advance(SCAN_TICKS);
  await expect(value).toHaveText("Last seen 2,400");
  await expect(row).toHaveAttribute("data-status", "last-seen");
  await expect(meter).toHaveAttribute("aria-valuenow", "2400");
  await expect(meter).toHaveAttribute(
    "aria-valuetext",
    "2,400 / 2,400 (last seen)",
  );
  await expectHeaderFits(page);
  await shoot("last-seen");

  // Damage dealt under fog after the scan does not reach the panel.
  await setHqHealth(1);
  await advance(1);
  await expect(value).toHaveText("Last seen 2,400");
  await expect(meter).toHaveAttribute("aria-valuenow", "2400");
});

test("the last-seen value still fits with the Command panel at its narrowest (#765, #188)", async ({
  page,
}) => {
  await page.addInitScript(([key, width]) => localStorage.setItem(key, width), [
    SIDEBAR_WIDTH_KEY,
    String(MIN_SIDEBAR_WIDTH),
  ] as const);
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();
  expect(
    await page
      .locator(".sidebar")
      .evaluate((e) => Math.round(e.getBoundingClientRect().width)),
  ).toBe(MIN_SIDEBAR_WIDTH);

  await page.evaluate(async (ticks) => {
    const viewPath = "/src/game/session.ts";
    const { view }: { view: GameView } = await import(
      /* @vite-ignore */ viewPath
    );
    view.state.players[0].scanUntil = view.state.tick + ticks;
  }, SCAN_TICKS);
  await page.evaluate(() => window.__BAC__!.advance(1));
  await expect(page.locator("#enemy-hq-value")).toHaveText("2,400 / 2,400");
  await page.evaluate((ticks) => window.__BAC__!.advance(ticks), SCAN_TICKS);
  await expect(page.locator("#enemy-hq-value")).toHaveText("Last seen 2,400");
  await expectHeaderFits(page);
  await page
    .locator(".sidebar")
    .screenshot({ path: test.info().outputPath("last-seen-narrowest.png") });
});
