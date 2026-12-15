import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import type { view as gameView } from "../../apps/web/src/game/session";
import type * as simulationApi from "../../packages/simulation/src/index";
import { MUSIC_TRACK } from "../../apps/web/src/soundscape/music-track";
import { DEFINITIONS } from "../../packages/content/src";
import { restartFromPause } from "./match-controls";

const status = (page: Page) =>
  page.evaluate(async () => {
    const path = "/src/music.ts",
      weapons = "/src/soundscape/weapon-player.ts";
    const music = await import(/* @vite-ignore */ path),
      firing = await import(/* @vite-ignore */ weapons);
    return { ...music.musicStatus(), weapons: firing.firingVoices() };
  });

test("the original recording stays constant through engine combat and quiet; lifecycle preserves position", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Object.assign(window, {
      firingFrequencies: [] as number[],
      musicStarts: 0,
    });
    const osc = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const node = osc.call(this),
        set = node.frequency.setValueAtTime.bind(node.frequency);
      node.frequency.setValueAtTime = (hz, at) => {
        (
          window as unknown as { firingFrequencies: number[] }
        ).firingFrequencies.push(hz);
        return set(hz, at);
      };
      return node;
    };
    const create = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      const node = create.call(this),
        start = node.start.bind(node);
      node.start = (when = 0, offset = 0, duration?) => {
        if (node.buffer && node.buffer.duration > 10)
          (window as unknown as { musicStarts: number }).musicStarts++;
        if (duration === undefined) start(when, offset);
        else start(when, offset, duration);
      };
      return node;
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect.poll(async () => (await status(page)).running).toBe(true);
  const before = await status(page);
  expect(before.sourceCount).toBe(1);
  expect(before.sourceGain).toBe(1);
  const path = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;
  // Staged proximity; real engine targeting, firing, observation and rendering.
  await page.evaluate(async (path) => {
    const api = (await import(/* @vite-ignore */ path)) as typeof simulationApi;
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: typeof gameView;
    };
    view.state.entities = view.state.entities.filter(
      (e) => e.kind === "headquarters",
    );
    view.state.players[1].credits = 0;
    const hq = api.headquarters(view.state, 0)!;
    api.spawnEntity(view.state, "soldier", 0, { x: hq.x + 3000, y: hq.y });
    const target = api.spawnEntity(view.state, "tank", 1, {
      x: hq.x + 5000,
      y: hq.y,
    });
    target.health = target.maxHealth = 10000;
  }, path);
  for (const hz of [170, 78])
    await expect
      .poll(() =>
        page.evaluate(
          (hz) =>
            (
              window as unknown as { firingFrequencies: number[] }
            ).firingFrequencies.includes(hz),
          hz,
        ),
      )
      .toBe(true);
  const fighting = await status(page);
  expect(fighting.sourceCount).toBe(1);
  expect(fighting.sourceGain).toBe(1);
  expect(fighting.position).toBeGreaterThan(before.position);
  expect(fighting.weapons).toBeLessThanOrEqual(24);
  expect(
    await page.evaluate(
      () => (window as unknown as { musicStarts: number }).musicStarts,
    ),
  ).toBe(1);
  await page.screenshot({ path: info.outputPath("recorded-music-combat.png") });
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: typeof gameView;
    };
    view.state.entities = view.state.entities.filter(
      (e) => e.kind === "headquarters",
    );
  });
  await page.waitForTimeout(500);
  expect((await status(page)).sourceGain).toBe(1);
  expect(
    await page.evaluate(
      () => (window as unknown as { musicStarts: number }).musicStarts,
    ),
  ).toBe(1);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect.poll(async () => (await status(page)).running).toBe(false);
  const paused = await status(page);
  expect(paused.weapons).toBe(0);
  await page.waitForTimeout(250);
  expect((await status(page)).position).toBeCloseTo(paused.position, 2);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect.poll(async () => (await status(page)).running).toBe(true);
  expect((await status(page)).position).toBeGreaterThanOrEqual(paused.position);
  // Deterministic visibility dispatch, rather than relying on headless focus.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await status(page)).running).toBe(false);
  const hidden = await status(page);
  await page.evaluate(() => {
    delete (document as unknown as { hidden?: boolean }).hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(async () => (await status(page)).running).toBe(true);
  expect((await status(page)).position).toBeGreaterThanOrEqual(hidden.position);
  await page.locator("#audio").click();
  await expect.poll(async () => (await status(page)).running).toBe(false);
  await page.locator("#audio").click();
  await expect.poll(async () => (await status(page)).running).toBe(true);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await restartFromPause(page);
  await expect.poll(async () => (await status(page)).running).toBe(true);
  expect((await status(page)).position).toBeLessThan(3);
  expect(errors).toEqual([]);
});

test("the bundled original decodes intact and every weapon profile renders", async ({
  page,
  request,
}) => {
  const asset = await request.get("/" + MUSIC_TRACK.path);
  expect(asset.ok()).toBe(true);
  const bytes = await asset.body();
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(
    MUSIC_TRACK.sha256,
  );
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const synthesis = "/src/soundscape/synth.ts",
      profiles = "/src/soundscape/weapon-profiles.ts";
    const { synthesize } = await import(/* @vite-ignore */ synthesis);
    const { WEAPON_PROFILES, UNKNOWN_SHOT } = await import(
      /* @vite-ignore */ profiles
    );
    const summaries: Record<
      string,
      { rms: number; peak: number; fingerprint: number }
    > = {};
    for (const [kind, voices] of Object.entries({
      ...WEAPON_PROFILES,
      unknown: UNKNOWN_SHOT,
    }) as [
      string,
      import("../../apps/web/src/soundscape/synth").SynthVoice[] | null,
    ][]) {
      if (!voices) continue;
      const context = new OfflineAudioContext(1, 24000, 24000);
      for (const voice of voices)
        synthesize(context, context.destination, voice, 0);
      const data = (await context.startRendering()).getChannelData(0);
      let sum = 0,
        peak = 0,
        fingerprint = 0;
      for (let i = 0; i < data.length; i++) {
        const sample = data[i]!;
        sum += sample * sample;
        peak = Math.max(peak, Math.abs(sample));
        fingerprint += sample * sample * (i + 1);
      }
      summaries[kind] = {
        rms: Math.sqrt(sum / data.length),
        peak,
        fingerprint,
      };
    }

    const path = "/audio/the-final-battle.ogg";
    const context = new OfflineAudioContext(2, 1, 24000);
    const recording = await context.decodeAudioData(
      await (await fetch(path)).arrayBuffer(),
    );
    let peak = 0,
      finite = true;
    for (let channel = 0; channel < recording.numberOfChannels; channel++)
      for (const sample of recording.getChannelData(channel)) {
        finite &&= Number.isFinite(sample);
        peak = Math.max(peak, Math.abs(sample));
      }
    return {
      summaries,
      duration: recording.duration,
      channels: recording.numberOfChannels,
      peak,
      finite,
    };
  });
  expect(result.duration).toBeGreaterThan(10);
  expect(result.channels).toBeGreaterThan(0);
  expect(result.finite).toBe(true);
  expect(result.peak).toBeGreaterThan(0.01);
  const soundingKinds =
    Object.values(DEFINITIONS).filter((definition) => definition.weapon)
      .length + 1;
  expect(Object.keys(result.summaries)).toHaveLength(soundingKinds);
  for (const voice of Object.values(result.summaries)) {
    expect(voice.rms).toBeGreaterThan(0.0001);
    expect(voice.peak).toBeLessThan(0.5);
    expect(Number.isFinite(voice.fingerprint)).toBe(true);
  }
  expect(
    new Set(
      Object.values(result.summaries).map((v) => v.fingerprint.toFixed(5)),
    ).size,
  ).toBe(soundingKinds);
});
