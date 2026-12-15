import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { POPULATION_LIMIT } from "../../packages/content/src/rules";
import type { view as View } from "../../apps/web/src/game/session";
import type { spawnEntity as SpawnEntity } from "../../packages/simulation/src/entities";
import { restartFromPause } from "./match-controls";

test.setTimeout(120_000);

test("repeat is a native toggle and shows when production runs out of credits", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const repeat = page.getByRole("button", {
    name: "Repeat Sentinel",
    exact: true,
  });
  const status = page.locator("#repeat-status");
  await repeat.click();
  await expect(repeat).toHaveAttribute("aria-pressed", "true");
  await expect(status).toHaveText("Repeating Sentinel");

  await page.locator("#pause").click();
  const produced = await page.evaluate(() => {
    window.__BAC__!.advance(200);
    return window.__BAC__!.snapshot().state.players[0].produced;
  });
  expect(produced).toBeGreaterThanOrEqual(2);
  await expect(repeat).toBeDisabled();

  await page.locator("#pause").click();
  await page.locator("#production-group-toggle-vehicles").click();
  const repeatArtillery = page.getByRole("button", {
    name: "Repeat Artillery",
    exact: true,
  });
  await expect(repeatArtillery).toBeEnabled();
  await repeatArtillery.focus();
  await expect(repeatArtillery).toBeFocused();
  await repeatArtillery.press("Space");
  await expect(page.locator("#repeat-soldier")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(repeatArtillery).toHaveAttribute("aria-pressed", "true");
  // Allow any Sentinel already in training to finish after switching kinds.
  await page.locator("#pause").click();
  await page.evaluate(() => window.__BAC__!.advance(100));
  await expect(status).toHaveText("Repeating Artillery: waiting for credits");
  await expect(status).toBeInViewport();
  await page.locator("#pause").click();
  await repeatArtillery.click();
  await expect(repeatArtillery).toHaveAttribute("aria-pressed", "false");
  await expect(status).toBeHidden();
});

test("repeat reports capacity, stops on a queue cancellation, and resets on restart", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.locator("#pause").click();
  const simulation =
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");
  const fixtureIds = await page.evaluate(
    async ({ simulation, cap }) => {
      const session = "/src/game/session.ts";
      const { view }: { view: typeof View } = await import(
        /* @vite-ignore */ session
      );
      const { spawnEntity }: { spawnEntity: typeof SpawnEntity } = await import(
        /* @vite-ignore */ simulation
      );
      const hq = view.state.entities.find(
        (e) => e.kind === "headquarters" && e.owner === 0,
      )!;
      const count = view.state.entities.filter(
        (e) => e.owner === 0 && e.kind !== "headquarters",
      ).length;
      return Array.from(
        { length: cap - count },
        () =>
          spawnEntity(view.state, "soldier", 0, { x: hq.x + 3000, y: hq.y }).id,
      );
    },
    { simulation, cap: POPULATION_LIMIT },
  );
  await page.locator("#pause").click();
  const repeat = page.getByRole("button", {
    name: "Repeat Sentinel",
    exact: true,
  });
  const status = page.locator("#repeat-status");
  await repeat.click();
  await expect(status).toHaveText(
    "Repeating Sentinel: waiting for unit capacity",
  );
  await expect(status).toBeInViewport();

  await page.evaluate(async (ids) => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    view.state.entities = view.state.entities.filter(
      (e) => !ids.includes(e.id),
    );
  }, fixtureIds);
  const cancel = page.getByRole("button", {
    name: /^Cancel Sentinel and stop repeat/,
  });
  await cancel.click();
  await expect(repeat).toHaveAttribute("aria-pressed", "false");
  await expect(status).toBeHidden();
  await expect(page.locator("#queue-count")).toHaveText("0 / 5");

  await repeat.click();
  await expect(repeat).toHaveAttribute("aria-pressed", "true");
  await page.locator("#pause").click();
  await expect(repeat).toBeDisabled();
  await restartFromPause(page);
  await expect(repeat).toHaveAttribute("aria-pressed", "false");
  await expect(status).toBeHidden();
  await expect(page.locator("#queue-count")).toHaveText("0 / 5");
});
