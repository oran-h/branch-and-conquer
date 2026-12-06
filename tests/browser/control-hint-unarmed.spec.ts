import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { EntityKind } from "../../packages/shared/src/index";
import {
  DEFINITIONS,
  THIEF_STEAL_CAP,
  THIEF_STEAL_PERCENT,
} from "../../packages/content/src/index";

// #894: selecting a Thief, Engineer, Troop Transport or Scout with a real
// click shows what it can do, instead of the empty-selection text, and an
// armed unit in the same selection keeps the combat hint.

const EMPTY = "Click a unit to select it.";
const COMBAT = "Right-click ground to move or an enemy to attack.";
const HINTS: Record<string, string> = {
  thief: `Right-click a completed enemy Refinery to steal ${THIEF_STEAL_PERCENT}% of their credits, up to ${THIEF_STEAL_CAP}. Right-click ground to move.`,
  engineer:
    "Right-click an enemy building below half health to capture it (not the headquarters or a tunnel entrance). Right-click ground to move.",
  "troop-transport": `Select up to ${DEFINITIONS["troop-transport"].transport!.capacity} Sentinels and right-click this transport to board them; Unload puts them down. Right-click ground to move.`,
  scout:
    "Scouts explore on their own until you give them an order. Right-click ground to move.",
};

/** Staged: one idle unit of `kind` for the player, a few tiles from the base. */
async function spawn(page: Page, kind: EntityKind, dy: number) {
  const simulation =
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");
  return page.evaluate(
    async ([path, kind, dy]) => {
      const session = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ session);
      const { spawnEntity } = await import(/* @vite-ignore */ path);
      const hq = view.state.entities.find(
        (e: { owner: number; kind: string }) =>
          e.owner === 0 && e.kind === "headquarters",
      );
      const unit = spawnEntity(view.state, kind, 0, {
        x: hq.x + 4500,
        y: hq.y + dy,
      });
      unit.order = { type: "idle" };
      return unit.id as number;
    },
    [simulation, kind, dy] as const,
  );
}

async function click(page: Page, id: number, shift = false) {
  await expect
    .poll(() => page.evaluate((i) => !!window.__BAC__!.screenPoint(i), id))
    .toBe(true);
  const at = (await page.evaluate((i) => window.__BAC__!.screenPoint(i), id))!;
  if (shift) await page.keyboard.down("Shift");
  await page.mouse.click(at.x, at.y);
  if (shift) await page.keyboard.up("Shift");
}

test("unarmed specialists get their own control hint (#894)", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  // The rule under test is the map without a cable car.
  expect(
    await page.evaluate(() => !!window.__BAC__!.snapshot().state.map.cableCar),
  ).toBe(false);
  const hint = page.locator("#control-hint");
  const text = hint.locator(".topbar-hint-text");
  await expect(hint).toBeVisible();

  const soldier = await spawn(page, "soldier", -2500);
  for (const [i, kind] of Object.keys(HINTS).entries()) {
    const id = await spawn(page, kind as EntityKind, i * 1200);
    await page.keyboard.press("Escape");
    await click(page, id);
    await expect
      .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
      .toEqual([id]);
    await expect(text).toHaveText(HINTS[kind]!);
    await expect(text).not.toContainText(EMPTY);
    // The instruction stays inside the top bar; a long one is clamped to two
    // lines and its full text is still reachable (#465, #466).
    const fit = await hint.evaluate((el) => {
      const bar = el.closest(".topbar")!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return box.left >= bar.left && box.right <= bar.right + 1;
    });
    expect(fit).toBe(true);
    await expect(hint.locator(".topbar-hint-full")).toHaveText(HINTS[kind]!);

    // With an armed unit in the selection, the combat hint still wins.
    await click(page, soldier, true);
    await expect
      .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
      .toHaveLength(2);
    await expect(text).toContainText(COMBAT);
  }

  // Nothing selected: the original instruction.
  await page.keyboard.press("Escape");
  await expect(text).toContainText(EMPTY);
  expect(errors).toEqual([]);
});
