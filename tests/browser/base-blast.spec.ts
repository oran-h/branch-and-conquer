import { expect, test, type Page, type TestInfo } from "@playwright/test";

type Entity = {
  id: number;
  kind: string;
  owner: number;
  x: number;
  y: number;
  health: number;
};

const RADIUS = 6500;
const CHARGE_TICKS = 80;
const CONFIRM_DELAY_MS = 500;

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const entities = async (page: Page) =>
  (await snapshot(page)).entities as unknown as Entity[];
const advance = (page: Page, ticks: number) =>
  page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);
const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );

/** Test staging through the development session module, as other specs do. */
function stage(page: Page, change: string, arg: unknown = null) {
  return page.evaluate(
    async ([change, arg]) => {
      const path = "/src/game/session.ts";
      const session = await import(/* @vite-ignore */ path);
      return new Function("session", "arg", change)(session, arg);
    },
    [change, arg] as const,
  );
}

/** Captures the battlefield; the pause banner is hidden for the capture only. */
async function capture(page: Page, info: TestInfo, name: string) {
  const style = await page.addStyleTag({
    content: "#paused-banner { visibility: hidden; }",
  });
  await frames(page);
  await page.locator("#game").screenshot({ path: info.outputPath(name) });
  await style.evaluate((node) => (node as Element).remove());
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

test("a confirmed Base Blast charges a visible zone, the opponent retreats and units inside are hit", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  // Two red Sentinels besiege the blue headquarters from near their firing
  // range (3.5-4 tiles; they fire from up to 4.35), too close to the center
  // to escape after the opponent's 2.5 s reaction. A third stands 5.2 tiles
  // out, not attacking, and can. One blue Sentinel stands inside the zone
  // too (staged positions).
  const all = await entities(page),
    hq = all.find((e) => e.owner === 0 && e.kind === "headquarters")!,
    red = all.filter((e) => e.owner === 1 && e.kind === "soldier"),
    blue = all.find((e) => e.owner === 0 && e.kind === "soldier")!;
  await stage(
    page,
    `const s = session.view.state;
     arg.red.forEach((id, i) => Object.assign(s.entities.find((e) => e.id === id),
       i === 2
         ? { x: arg.x + 5200, y: arg.y, movement: { path: [], pathGoal: "", blockedTicks: 0 }, order: { type: "idle" } }
         : { x: arg.x + 3500 + i * 150, y: arg.y - 1200 + i * 700, movement: { path: [], pathGoal: "", blockedTicks: 0 },
             order: { type: "attack", targetId: arg.hq } }));
     Object.assign(s.entities.find((e) => e.id === arg.blue),
       { x: arg.x + 1500, y: arg.y + 1800, movement: { path: [], pathGoal: "", blockedTicks: 0 }, order: { type: "idle" },
         weapon: { nextAttack: 1e9 } });`,
    { red: red.map((e) => e.id), blue: blue.id, hq: hq.id, x: hq.x, y: hq.y },
  );
  await frames(page);

  // Open the Abilities tab; Base Blast needs two clicks.
  const at = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    hq.id,
  );
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.locator("#production-group-toggle-abilities").click();
  const button = page.locator("#base-blast");
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  await expect(button).toContainText("Base Blast");
  // A fast double click only arms it: the second click is too soon to
  // count as the confirmation.
  await button.dblclick();
  await expect(button).toContainText("Confirm Base Blast");
  await advance(page, 1);
  expect((await snapshot(page)).baseBlasts).toEqual([]);
  // A deliberate second click after the short delay starts it.
  await page.waitForTimeout(CONFIRM_DELAY_MS + 100);
  await button.click();
  await expect
    .poll(async () => (await snapshot(page)).baseBlasts.length)
    .toBe(1);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const started = (await snapshot(page)).baseBlasts[0]!.startTick;

  // While it charges the zone is drawn and the button is spent.
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute(
    "aria-description",
    "The Base Blast has already been used.",
  );
  // The countdown is written out, not only drawn in red.
  await expect(button).toContainText(/Base Blast in [1-4] s/);
  await expect(page.locator("#base-blast-alert")).toHaveText(
    /^Your Base Blast in [1-4] s: units above ground within 6.5 tiles of your headquarters are hit, yours too\.$/,
  );
  await capture(page, info, "base-blast-charging.png");

  // Detonation: run the remaining charge through the normal tick path, with
  // the computer opponent deciding every tick.
  const now = (await snapshot(page)).tick;
  await advance(page, started + CHARGE_TICKS - now - 1);
  const before = await entities(page);
  const redSentinels = before.filter(
    (e) => e.owner === 1 && e.kind === "soldier",
  );
  // The opponent noticed the blast and retreated: at least one Sentinel is
  // out of the zone; the others, too close to the center, are still in it.
  const outside = redSentinels.filter((e) => distance(e, hq) > RADIUS);
  const inside = redSentinels.filter((e) => distance(e, hq) <= RADIUS);
  expect(outside.length, "Red retreated out of the zone").toBeGreaterThan(0);
  await advance(page, 1);
  await frames(page);
  const after = await entities(page);
  expect(
    (await snapshot(page)).events.some((e) => e.type === "base-blast"),
  ).toBe(true);
  // The blue Sentinel inside the zone is destroyed. Red Sentinels that got
  // out are untouched and the ones still inside are destroyed.
  expect(after.some((e) => e.id === blue.id)).toBe(false);
  for (const unit of outside)
    expect(after.find((e) => e.id === unit.id)?.health).toBe(unit.health);
  for (const unit of inside)
    expect(after.some((e) => e.id === unit.id)).toBe(false);
  // Once it has gone off, the warning is gone.
  await expect(page.locator("#base-blast-alert")).toBeEmpty();
  await capture(page, info, "base-blast-detonation.png");
  expect(errors).toEqual([]);
});
