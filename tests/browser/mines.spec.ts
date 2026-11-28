import { expect, test } from "@playwright/test";
import {
  BATTLEFIELDS,
  DEFAULT_BATTLEFIELD,
} from "../../packages/content/src/index";
import { TILE } from "../../packages/shared/src/index";
import { restartFromPause } from "./match-controls";

// The first blue Sentinel of a new match on the default battlefield stands
// three tiles east of and one tile north of the blue headquarters, whose tile
// the battlefield layout gives (`createGame`). The mine goes under it (#455).
const [hqX, hqY] = BATTLEFIELDS[DEFAULT_BATTLEFIELD].headquarters[0];
const SENTINEL_TILE = { tileX: hqX + 3, tileY: hqY - 1 };

test("places a mine from the Sentinel panel, spends once, and clears it on restart", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(3));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const button = page.getByRole("button", { name: /Place mine/ });
  await expect(button).toBeHidden();
  const at = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(at.x, at.y);
  await expect(button).toBeEnabled();
  const selected = await page.evaluate(() => window.__BAC__!.snapshot());
  expect(selected.selected).toEqual([3]);
  const sentinel = selected.state.entities.find((e) => e.id === 3)!;
  expect({
    owner: sentinel.owner,
    kind: sentinel.kind,
    tileX: Math.floor(sentinel.x / TILE),
    tileY: Math.floor(sentinel.y / TILE),
  }).toEqual({ owner: 0, kind: "soldier", ...SENTINEL_TILE });
  const credits = Number(await page.locator("#credits").innerText());
  await button.click();
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute(
    "title",
    "This tile already has a mine.",
  );
  const state = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(state.players[0].credits).toBe(credits - 50);
  expect(state.mines).toEqual([
    { id: expect.any(Number), owner: 0, ...SENTINEL_TILE },
  ]);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await restartFromPause(page);
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().state.mines),
  ).toEqual([]);
});
