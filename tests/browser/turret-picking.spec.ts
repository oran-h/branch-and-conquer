import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";

/**
 * The #414 review's native check: the baked Turret's gun reaches past its
 * 24 px hit radius, so a click on the gun's outer pixels must select it
 * through the sprite silhouette, at both viewport sizes.
 */

// The Turret sheet's frame size, display size and ground origin.
const FRAME = 112,
  DISPLAY = 92,
  OX = 0.5 * 112,
  OY = 0.619 * 112;

/**
 * Per frame, the centres of solid 3x3 blocks of the blue sheet past 30 px from
 * the ground origin, as screen offsets at zoom 1, farthest first.
 */
function outer(): { x: number; y: number }[][] {
  const file = readFileSync(
    new URL("../../apps/web/src/art/units3d/turret-0.png", import.meta.url),
  );
  let width = 0;
  const data: Buffer[] = [];
  for (let at = 8; at < file.length;) {
    const len = file.readUInt32BE(at),
      type = file.toString("latin1", at + 4, at + 8),
      body = file.subarray(at + 8, at + 8 + len);
    if (type === "IHDR") width = body.readUInt32BE(0);
    else if (type === "IDAT") data.push(body);
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(data)),
    row = width * 4;
  const a = (x: number, y: number) => raw[y * (row + 1) + 1 + x * 4 + 3]!;
  const s = DISPLAY / FRAME;
  return Array.from({ length: 16 }, (_, f) => {
    const out: { x: number; y: number }[] = [];
    for (let y = 2; y < FRAME - 2; y++)
      for (let x = 2; x < FRAME - 2; x++) {
        const dx = (x + 0.5 - OX) * s,
          dy = (y + 0.5 - OY) * s;
        // A solid 3x3 block, well past the radius.
        let solid = true;
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++)
            if (a(f * FRAME + x + i, y + j) < 250) solid = false;
        if (solid && Math.hypot(dx, dy) > 30) out.push({ x: dx, y: dy });
      }
    return out.sort((p, q) => Math.hypot(q.x, q.y) - Math.hypot(p.x, p.y));
  });
}

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const drawn = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => window.__BAC__!.viewDrawn()))
    .toBe(true);

test("a click on the Turret's outer gun selects it", async ({ page }) => {
  test.setTimeout(180_000);
  const OUTER = outer();
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: /^Resume/ }).click();
  await drawn(page);
  const build = page.getByRole("button", { name: /Build Turret/ });
  await expect(async () => {
    await page.locator("#home").click();
    await expect(build).toBeEnabled({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await build.click();
  const home = (await state(page)).entities.find((e) => e.id === 1)!;
  const zoomNow = async () =>
    page.evaluate(() => {
      const g = window.__BAC__!,
        s = g.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!,
        b = s.entities.find((e) => e.id === 3)!;
      const pa = g.screenPoint(1)!,
        pb = g.screenPoint(3)!;
      return (pb.x - pa.x) / ((b.x - a.x) * 0.04);
    });
  let placed = false;
  for (const [dx, dy] of [
    [4, 3],
    [-4, 3],
    [4, -3],
    [-4, -3],
    [5, 0],
    [-5, 0],
    [0, 5],
    [0, -5],
    [5, 2],
    [-5, 2],
  ]) {
    const z = await zoomNow();
    const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
    const tx = (Math.floor(home.x / 1000) + dx! + 0.5) * 1000,
      ty = (Math.floor(home.y / 1000) + dy! + 0.5) * 1000;
    const p = {
      x: hq.x + (tx - home.x) * 0.04 * z,
      y: hq.y + (ty - home.y) * 0.04 * z,
    };
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(150);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(250);
    if ((await build.getAttribute("aria-pressed")) === "false") {
      placed = true;
      break;
    }
  }
  expect(placed).toBe(true);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(400));
  const turret = (await state(page)).entities.find(
    (e) => e.kind === "turret" && e.owner === 0,
  )!;
  expect(turret.construction).toBe(0);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await drawn(page);
  const facing = (await state(page)).entities.find(
    (e) => e.id === turret.id,
  )!.facing;
  const step = (Math.PI * 2) / 16;
  const frame = ((Math.round(facing / step) % 16) + 16) % 16;
  const z = await zoomNow();
  const centre = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    turret.id,
  );
  await page.mouse.click(centre.x, centre.y);
  await expect(page.locator("#selection-title")).toHaveText("Turret");
  // Clear the selection with a click on open ground beyond the gun, then
  // click the gun itself.
  const gun = OUTER[frame]![0]!;
  const len = Math.hypot(gun.x, gun.y);
  const away = {
    x: centre.x + (gun.x / len) * 70 * z,
    y: centre.y + (gun.y / len) * 70 * z,
  };
  await page.mouse.click(away.x, away.y);
  await expect(page.locator("#selection-title")).not.toHaveText("Turret");
  const target = { x: centre.x + gun.x * z, y: centre.y + gun.y * z };
  // The review's pixel was about 34.5 px right and 17.5 px up at 100% zoom.
  expect(Math.hypot(gun.x, gun.y) * z).toBeGreaterThan(24 * z);
  await page.mouse.click(target.x, target.y);
  await expect(page.locator("#selection-title")).toHaveText("Turret");
});
