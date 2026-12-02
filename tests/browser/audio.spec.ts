import { expect, test, type Page } from "@playwright/test";
import { restartFromPause } from "./match-controls";
import type { view as gameView } from "../../apps/web/src/game/session";
// These checks prove which sounds are created, on which volume channel, and
// when; they cannot judge how the mix sounds. That needs a listening check.

type Tone = { hz: number; at: number };
type Recorder = { tones: Tone[] };

/** Records the starting frequency and scheduled time of every tone the game creates. */
async function recordTones(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Recorder;
    w.tones = [];
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const oscillator = create.call(this);
      const param = oscillator.frequency;
      const set = param.setValueAtTime.bind(param);
      param.setValueAtTime = (value: number, time: number) => {
        w.tones.push({ hz: Math.round(value), at: time });
        return set(value, time);
      };
      return oscillator;
    };
  });
}
const tones = (page: Page) =>
  page.evaluate(() => (window as unknown as Recorder).tones.map((t) => t.hz));
const clearTones = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as Recorder).tones = [];
  });

const music = (page: Page) =>
  page.evaluate(async () => {
    const path = "/src/music.ts";
    const m = await import(/* @vite-ignore */ path);
    return { mode: m.currentMusicMode(), running: m.musicRunning() };
  });
/**
 * Channel gains as whole percentages (Web Audio stores 32-bit floats).
 * Chrome only advances a gain's level while something flows through it, as
 * when a real sound plays, so a silent probe passes through every channel first.
 */
const levels = (page: Page): Promise<Record<string, number> | undefined> =>
  page.evaluate(async () => {
    const path = "/src/audio.ts";
    const audio = await import(/* @vite-ignore */ path);
    for (const category of audio.SOUND_CATEGORIES) {
      const output = audio.channel(category);
      if (!output) continue;
      const { context, input } = output as {
        context: AudioContext;
        input: AudioNode;
      };
      const probe = context.createConstantSource();
      const silent = context.createGain();
      silent.gain.value = 0;
      probe.connect(silent).connect(input);
      probe.start();
      probe.stop(context.currentTime + 0.15);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    const gains: Record<string, number> | undefined = audio.channelLevels();
    return (
      gains &&
      Object.fromEntries(
        Object.entries(gains).map(([k, v]) => [k, Math.round(v * 100)]),
      )
    );
  });

const PURCHASE = [1568, 2093];
const PRODUCED = 620;
const ORDER = 440;
// Keep music silent when checking isolated interface cues.

const slider = (page: Page, name: string) =>
  page.getByRole("slider", { name, exact: true });

async function setSlider(page: Page, name: string, value: number) {
  await slider(page, name).fill(String(value));
}

test("music follows the match, sliders set their own channel, and purchases ring", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await recordTones(page);
  await page.goto("/");

  // Music waits for the player's Start click (browser autoplay rules).
  expect(await music(page)).toEqual({ mode: "stopped", running: false });
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect
    .poll(() => music(page))
    .toEqual({
      mode: "playing",
      running: true,
    });
  // The recording and all channels default to full source level.
  await expect
    .poll(() => levels(page))
    .toEqual({ master: 100, music: 100, combat: 100, interface: 100 });

  // Pause stops the recording; Settings keeps it audible for volume preview.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect
    .poll(() => music(page))
    .toEqual({
      mode: "paused",
      running: false,
    });
  await page
    .locator("#paused-banner")
    .getByRole("button", { name: "Settings" })
    .click();
  await expect
    .poll(() => music(page))
    .toEqual({
      mode: "playing",
      running: true,
    });

  // Each slider moves only its own channel.
  await setSlider(page, "Music", 20);
  await setSlider(page, "Combat sounds", 30);
  await setSlider(page, "Interface sounds", 40);
  await setSlider(page, "Master volume", 50);
  await expect
    .poll(() => levels(page))
    .toEqual({ master: 50, music: 20, combat: 30, interface: 40 });
  await expect(page.locator("#setting-music-volume-value")).toHaveText("20%");

  // Keyboard users can adjust a slider. (Arrow keys are captured page-wide
  // by the battlefield's camera keys, a separate existing issue.)
  await slider(page, "Music").focus();
  await page.keyboard.press("End");
  await expect(slider(page, "Music")).toHaveValue("100");
  await page.keyboard.press("Home");
  await expect(slider(page, "Music")).toHaveValue("0");

  // A muted music channel stops its loop source.
  await setSlider(page, "Music", 0);
  await expect.poll(async () => (await music(page)).running).toBe(false);
  await page.keyboard.press("Escape");
  await expect
    .poll(() => music(page))
    .toEqual({
      mode: "paused",
      running: false,
    });
  await page.getByRole("button", { name: /^Resume/ }).click();

  // With music silent, a purchase plays exactly the cash-register tones.
  await clearTones(page);
  await page.locator("#produce-soldier").click();
  await expect.poll(() => tones(page)).toEqual(PURCHASE);
  expect(await tones(page)).not.toContain(ORDER);

  // The completed unit still plays the existing "unit ready" tone.
  // Real-time waits depend on machine speed: software-rendered test browsers
  // can run the match at under half speed at large sizes. As docs/testing.md
  // recommends, skip ahead with the normal per-tick game rules instead.
  const production = () =>
    page.evaluate(async () => {
      const path = "/src/game/session.ts";
      const { view }: { view: typeof gameView } = await import(
        /* @vite-ignore */ path
      );
      const hq = view.state.entities.find(
        (e) => e.kind === "headquarters" && e.owner === 0,
      )!;
      return {
        remaining: hq.queue[0]?.remaining ?? 0,
        sentinels: view.state.entities.filter(
          (e) => e.kind === "soldier" && e.owner === 0,
        ).length,
      };
    });
  // The purchase command joins the queue on the next simulation tick.
  await expect
    .poll(async () => (await production()).remaining)
    .toBeGreaterThan(0);
  const queued = await production();
  await page.evaluate(
    (ticks) => window.__BAC__!.advance(ticks),
    queued.remaining,
  );
  // The player's own Sentinel came out, so the tone is not the opponent's.
  expect((await production()).sentinels).toBe(queued.sentinels + 1);
  await expect.poll(() => tones(page)).toContain(PRODUCED);

  // Other commands keep the original order beep.
  await clearTones(page);
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view, issue } = await import(/* @vite-ignore */ path);
    const hq = (view as typeof gameView).state.entities.find(
      (e) => e.kind === "headquarters" && e.owner === 0,
    )!;
    issue({
      type: "set-rally",
      headquartersId: hq.id,
      destination: { x: hq.x + 4000, y: hq.y },
    });
  });
  await expect.poll(() => tones(page)).toEqual([ORDER]);

  // Any command that spends credits rings, not only a unit: research here.
  await clearTones(page);
  const researched = await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view, issue } = await import(/* @vite-ignore */ path);
    const state = (view as typeof gameView).state;
    const hq = state.entities.find(
      (e) => e.kind === "headquarters" && e.owner === 0,
    )!;
    // Staged so the research is affordable whatever has been spent so far.
    state.players[0].credits = 1000;
    return issue({
      type: "research",
      headquartersId: hq.id,
      upgrade: "sentinel-weapons",
    });
  });
  expect(researched).toBe(true);
  await expect.poll(() => tones(page)).toEqual(PURCHASE);

  // Interface sounds at 0% silence purchases without affecting other channels.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page
    .locator("#paused-banner")
    .getByRole("button", { name: "Settings" })
    .click();
  await setSlider(page, "Interface sounds", 0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Resume/ }).click();
  await clearTones(page);
  await page.locator("#produce-soldier").click();
  await page.waitForTimeout(300);
  expect(await tones(page)).toEqual([]);
  expect((await levels(page))!.combat).toBe(30);

  // The header toggle mutes everything and disables every slider.
  await page.locator("#audio").click();
  await expect.poll(async () => (await levels(page))!.master).toBe(0);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page
    .locator("#paused-banner")
    .getByRole("button", { name: "Settings" })
    .click();
  await expect(page.getByLabel("Sound", { exact: true })).not.toBeChecked();
  for (const name of [
    "Master volume",
    "Music",
    "Combat sounds",
    "Interface sounds",
  ])
    await expect(slider(page, name)).toBeDisabled();
  await page.getByLabel("Sound", { exact: true }).check();
  await setSlider(page, "Music", 60);
  await page.keyboard.press("Escape");

  // Settings saved on this device are restored after a reload.
  await page.reload();
  await page
    .getByRole("navigation", { name: "Main menu" })
    .getByRole("button", { name: "Settings" })
    .click();
  await expect(slider(page, "Master volume")).toHaveValue("50");
  await expect(slider(page, "Music")).toHaveValue("60");
  await expect(slider(page, "Combat sounds")).toHaveValue("30");
  await expect(slider(page, "Interface sounds")).toHaveValue("0");
  await page.keyboard.press("Escape");
  expect(await music(page)).toEqual({ mode: "stopped", running: false });
  expect(errors).toEqual([]);
});

test("restarting rewinds one cached native recording loop", async ({
  page,
}) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const starts: { offset: number; loop: boolean; duration: number }[] = [];
    Object.assign(window, { recordingStarts: starts });
    const create = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      const node = create.call(this),
        start = node.start.bind(node);
      node.start = (when = 0, offset = 0, duration?) => {
        if (node.buffer && node.buffer.duration > 10)
          starts.push({
            offset,
            loop: node.loop,
            duration: node.buffer.duration,
          });
        if (duration === undefined) start(when, offset);
        else start(when, offset, duration);
      };
      return node;
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect.poll(async () => (await music(page)).running).toBe(true);
  for (let restart = 0; restart < 3; restart++) {
    await page.getByRole("button", { name: /^Pause/ }).click();
    await expect.poll(async () => (await music(page)).running).toBe(false);
    await restartFromPause(page);
    await expect.poll(async () => (await music(page)).running).toBe(true);
  }
  await page.waitForTimeout(1000);
  const starts = await page.evaluate(
    () =>
      (
        window as unknown as {
          recordingStarts: {
            offset: number;
            loop: boolean;
            duration: number;
          }[];
        }
      ).recordingStarts,
  );
  expect(starts).toHaveLength(4);
  expect(
    starts.every(
      (start) => start.offset === 0 && start.loop && start.duration > 10,
    ),
  ).toBe(true);
  expect(new Set(starts.map((start) => start.duration)).size).toBe(1);
  expect(errors).toEqual([]);
});

test("distinct action sounds follow command outcomes and mute settings", async ({
  page,
}) => {
  await recordTones(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.evaluate(async () => {
    const path = "/src/audio.ts";
    const audio = await import(/* @vite-ignore */ path);
    audio.setCategoryVolume("music", 0);
  });
  await clearTones(page);
  const result = await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { issue, view } = await import(/* @vite-ignore */ path);
    view.state.players[0].credits = 10000;
    return issue({
      type: "build",
      buildingKind: "turret",
      tileX: -1,
      tileY: -1,
    });
  });
  expect(result).toBe(false);
  await expect.poll(() => tones(page)).toEqual([220]);
  await clearTones(page);
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { issue } = await import(/* @vite-ignore */ path);
    issue({ type: "produce", headquartersId: 1, kind: "soldier" });
  });
  await expect.poll(() => tones(page)).toEqual(PURCHASE);
  await page.evaluate(() => window.__BAC__!.advance(1));
  await clearTones(page);
  const cancelled = await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { issue } = await import(/* @vite-ignore */ path);
    return issue({ type: "cancel", headquartersId: 1 });
  });
  expect(cancelled).toBe(true);
  await expect.poll(() => tones(page)).toEqual([350]);
  await clearTones(page);
  const deployed = await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { issue } = await import(/* @vite-ignore */ path);
    return issue({
      type: "build",
      buildingKind: "turret",
      tileX: 13,
      tileY: 37,
    });
  });
  expect(deployed).toBe(true);
  await expect.poll(() => tones(page)).toEqual([180]);
  await page.locator("#audio").click();
  await clearTones(page);
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { issue } = await import(/* @vite-ignore */ path);
    issue({ type: "build", buildingKind: "turret", tileX: -1, tileY: -1 });
  });
  expect(await tones(page)).toEqual([]);
});
