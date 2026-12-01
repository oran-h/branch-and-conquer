import { expect, test, type Page } from "@playwright/test";
import type { view as gameView } from "../../apps/web/src/game/session";
import { restartFromPause } from "./match-controls";

/** What the stubbed SpeechSynthesis heard, kept on `window.__speech`. */
interface SpeechLog {
  spoken: { text: string; volume: number }[];
  cancels: number;
  /** Whether utterances end by themselves, as real speech does. */
  autoEnd: boolean;
}

declare global {
  interface Window {
    __speech?: SpeechLog;
  }
}

/**
 * Replaces the browser's speech engine before the game loads, so the test
 * hears exactly what the announcer asked for and nothing is played aloud.
 * Like the real engine, cancelling reports an error on the current line.
 */
async function stubSpeech(page: Page, autoEnd: boolean): Promise<void> {
  await page.addInitScript((autoEnd) => {
    type Line = {
      text: string;
      volume: number;
      onend?: () => void;
      onerror?: () => void;
    };
    const log = { spoken: [] as Line[], cancels: 0, autoEnd };
    let current: Line | undefined;
    Object.defineProperty(window, "__speech", {
      get: () => ({
        ...log,
        spoken: log.spoken.map(({ text, volume }) => ({ text, volume })),
      }),
    });
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak(line: Line) {
          log.spoken.push(line);
          current = line;
          if (log.autoEnd)
            setTimeout(() => {
              if (current !== line) return;
              current = undefined;
              line.onend?.();
            }, 30);
        },
        cancel() {
          log.cancels++;
          const line = current;
          current = undefined;
          line?.onerror?.();
        },
      },
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: class {
        volume = 1;
        constructor(readonly text: string) {}
      },
    });
  }, autoEnd);
}

const speech = (page: Page) => page.evaluate(() => window.__speech!);
const said = async (page: Page) =>
  (await speech(page)).spoken.map((s) => s.text);
const count = async (page: Page, text: string) =>
  (await said(page)).filter((t) => t === text).length;

/** Runs normal ticks until `done` holds in the page, at most `limit` ticks. */
async function advanceUntil(
  page: Page,
  done: string,
  limit = 2000,
): Promise<void> {
  const reached = await page.evaluate(
    async ([done, limit]) => {
      const { view } = (await import(
        /* @vite-ignore */ String("/src/game/session.ts")
      )) as { view: typeof gameView };
      const check = new Function("state", `return ${done};`) as (
        s: typeof view.state,
      ) => boolean;
      for (let i = 0; i < limit && !check(view.state); i += 10)
        window.__BAC__!.advance(10);
      return check(view.state);
    },
    [done, limit] as const,
  );
  expect(reached, done).toBe(true);
}

/** Staged setup inside the live match (the rules then run normally). */
async function stage(page: Page, script: string): Promise<void> {
  await page.evaluate(async (script) => {
    const { view } = (await import(
      /* @vite-ignore */ String("/src/game/session.ts")
    )) as { view: typeof gameView };
    new Function("state", script)(view.state);
  }, script);
}

async function startSkirmish(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  return errors;
}

async function selectHeadquarters(page: Page): Promise<void> {
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
}

/** Screen position of a tile centre, from two known entity positions. */
async function tilePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([tx, ty]) => {
      const game = window.__BAC__!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!;
      const b = s.entities.find((e) => e.id === 3)!;
      const pa = game.screenPoint(1)!,
        pb = game.screenPoint(3)!;
      const sx = (pb.x - pa.x) / (b.x - a.x),
        sy = (pb.y - pa.y) / (b.y - a.y);
      return {
        x: pa.x + ((tx! + 0.5) * 1000 - a.x) * sx,
        y: pa.y + ((ty! + 0.5) * 1000 - a.y) * sy,
      };
    },
    [tileX, tileY],
  );
}

test("the announcer speaks the player's own events through SpeechSynthesis", async ({
  page,
}) => {
  test.setTimeout(180000);
  await stubSpeech(page, true);
  // A saved master volume of 35%: speech must follow it.
  await page.addInitScript(() => {
    if (!localStorage.getItem("bac-settings"))
      localStorage.setItem("bac-settings", JSON.stringify({ volume: 35 }));
  });
  const errors = await startSkirmish(page);

  // Unit ready: a Sentinel ordered with the real production button.
  await selectHeadquarters(page);
  await page.locator("#produce-soldier").click();
  await advanceUntil(page, "state.players[0].produced >= 1");
  await expect.poll(() => said(page)).toEqual(["Unit ready"]);
  expect((await speech(page)).spoken[0]!.volume).toBeCloseTo(0.35);

  // Construction complete: a Turret placed with a native click.
  await selectHeadquarters(page);
  // Buildings have their own command tab (main's command panel).
  await page.locator("#production-group-toggle-buildings").click();
  await page.getByRole("button", { name: /Build Turret/ }).click();
  const site = await tilePoint(page, 13, 37);
  await page.mouse.click(site.x, site.y);
  await advanceUntil(
    page,
    "state.entities.some(e => e.kind === 'turret' && e.owner === 0 && e.construction === 0)",
  );
  await expect.poll(() => count(page, "Construction complete")).toBe(1);

  // Insufficient funds: the production key pressed without the credits.
  // Staged: the player's credits are emptied.
  await stage(page, "state.players[0].credits = 0;");
  await selectHeadquarters(page);
  await page.keyboard.press("r");
  await expect(page.locator("#message")).toHaveText("Not enough credits.");
  await expect.poll(() => count(page, "Insufficient funds")).toBe(1);
  await page.keyboard.press("r");
  await page.keyboard.press("r");
  expect(await count(page, "Insufficient funds")).toBe(1);

  // Our base is under attack!: an enemy Sentinel shoots the new Turret.
  // Staged: it is moved beside the Turret and ordered to attack it, and the
  // Turret is not allowed to fire back; the hits follow the normal rules.
  await stage(
    page,
    `const turret = state.entities.find(e => e.kind === "turret" && e.owner === 0);
     turret.weapon.nextAttack = Number.MAX_SAFE_INTEGER;
     const raider = state.entities.find(e => e.kind === "soldier" && e.owner === 1);
     raider.x = turret.x + 2500; raider.y = turret.y; raider.path = [];
     raider.order = { type: "attack", targetId: turret.id };
     raider.weapon.nextAttack = state.tick;`,
  );
  await advanceUntil(
    page,
    "state.entities.some(e => e.kind === 'turret' && e.owner === 0 && e.health < e.maxHealth)",
    400,
  );
  await expect.poll(() => count(page, "Our base is under attack!")).toBe(1);
  // Later hits fall inside the 15-second cooldown.
  await page.evaluate(() => window.__BAC__!.advance(60));
  expect(await count(page, "Our base is under attack!")).toBe(1);
  expect(errors).toEqual([]);
});

test("speech stops on pause, restart and the main menu, and follows Sound and the setting", async ({
  page,
}) => {
  test.setTimeout(180000);
  // Lines never end by themselves, so stopping must cancel them.
  await stubSpeech(page, false);
  const errors = await startSkirmish(page);
  const produce = async () => {
    await selectHeadquarters(page);
    await page.locator("#produce-soldier").click();
  };

  await produce();
  await advanceUntil(page, "state.players[0].produced >= 1");
  await expect.poll(() => said(page)).toEqual(["Unit ready"]);
  // Pausing cuts the line off within a timer update (100 ms), long before
  // the 8-second watchdog for lines whose end is never reported.
  const fast = { timeout: 1000 };
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect.poll(async () => (await speech(page)).cancels, fast).toBe(1);
  // While paused nothing is said, even when time is stepped and the enemy
  // hits the headquarters (a line that would otherwise interrupt anything).
  // Staged: an enemy Sentinel is moved beside the headquarters to attack it,
  // made durable so the defending Sentinels cannot kill it first, and the
  // enemy is given sight of the base (an attack on unexplored ground drops).
  await stage(
    page,
    `const hq = state.entities.find(e => e.kind === "headquarters" && e.owner === 0);
     const raider = state.entities.find(e => e.kind === "soldier" && e.owner === 1);
     state.explored[1] = state.explored[1].map(() => 1);
     raider.health = raider.maxHealth = 100000;
     raider.x = hq.x + 3500; raider.y = hq.y; raider.path = [];
     raider.order = { type: "attack", targetId: hq.id };
     raider.weapon.nextAttack = state.tick;`,
  );
  await advanceUntil(
    page,
    "state.entities.some(e => e.kind === 'headquarters' && e.owner === 0 && e.health < e.maxHealth)",
    400,
  );
  await page.waitForTimeout(300);
  expect(await said(page)).toEqual(["Unit ready"]);

  // A restart starts silent and with fresh cooldowns.
  await restartFromPause(page);
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick < 50);
  await produce();
  await advanceUntil(page, "state.players[0].produced >= 1");
  await expect.poll(() => said(page)).toEqual(["Unit ready", "Unit ready"]);

  // Leaving for the main menu (through the pause panel) cuts off the line.
  const cancels = (await speech(page)).cancels;
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Main menu", exact: true }).click();
  await page.locator("#leave-match-confirm").click();
  await expect(page.locator("#start-screen")).toBeVisible();
  await expect
    .poll(async () => (await speech(page)).cancels, fast)
    .toBeGreaterThan(cancels);

  // Voice announcer off: persisted like the other settings, and silent.
  const menu = page.getByRole("navigation", { name: "Main menu" });
  await menu.getByRole("button", { name: "Settings" }).click();
  const voice = page.getByLabel("Voice announcer");
  await expect(voice).toBeChecked();
  await page.getByLabel("Sound", { exact: true }).uncheck();
  await expect(voice).toBeDisabled();
  await page.getByLabel("Sound", { exact: true }).check();
  await voice.uncheck();
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("bac-settings")!),
    ),
  ).toMatchObject({ sound: true, voiceAnnouncer: false });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await produce();
  await advanceUntil(page, "state.players[0].produced >= 1");
  // The Sound button mutes the announcer too.
  await menuSetting(page, true);
  await page.locator("#audio").click();
  await expect(page.locator("#audio")).toHaveAttribute("aria-pressed", "false");
  await produce();
  await advanceUntil(page, "state.players[0].produced >= 2");
  await page.waitForTimeout(250);
  expect(await said(page)).toEqual(["Unit ready", "Unit ready"]);

  // The choice survives a reload.
  await page.reload();
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await menu.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByLabel("Voice announcer")).toBeChecked();
  await expect(page.getByLabel("Sound", { exact: true })).not.toBeChecked();
  expect(errors).toEqual([]);
});

/** Turns the Voice announcer setting on or off from the pause panel. */
async function menuSetting(page: Page, on: boolean): Promise<void> {
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.locator("#pause-settings").click();
  await page.getByLabel("Voice announcer").setChecked(on);
  await page.keyboard.press("Escape");
  await page.locator("#pause").click();
  await expect(page.locator("#paused-banner")).toBeHidden();
}

test("without SpeechSynthesis the game plays on silently, without errors", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.addInitScript(() => {
    for (const name of ["speechSynthesis", "SpeechSynthesisUtterance"])
      Object.defineProperty(window, name, {
        configurable: true,
        value: undefined,
      });
  });
  const errors = await startSkirmish(page);
  await selectHeadquarters(page);
  await page.locator("#produce-soldier").click();
  await advanceUntil(page, "state.players[0].produced >= 1");
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.locator("#pause-settings").click();
  await expect(page.getByLabel("Voice announcer")).toBeDisabled();
  await expect(page.locator("#voice-note")).toHaveText(
    "Spoken alerts are not available in this browser.",
  );
  expect(errors).toEqual([]);
});
