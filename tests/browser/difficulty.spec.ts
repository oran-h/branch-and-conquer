import { expect, test } from "@playwright/test";
import { restartFromPause } from "./match-controls";

test("selects Normal (default) vs Hard difficulty on the main menu and preserves it across restart", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?seed=2026");
  await expect(
    page.getByRole("button", { name: "Start skirmish" }),
  ).toBeEnabled();

  const difficultyGroup = page.getByRole("group", { name: "Difficulty" });
  const normalBtn = difficultyGroup.getByRole("button", { name: "Normal" });
  const hardBtn = difficultyGroup.getByRole("button", { name: "Hard" });

  // Normal control: default selection builds zero AI turrets.
  await expect(normalBtn).toHaveAttribute("aria-pressed", "true");
  await expect(hardBtn).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(2400));
  const normalSnap = await page.evaluate(() => window.__BAC__!.snapshot());
  expect(normalSnap.state.difficulty).toBe("normal");
  expect(
    normalSnap.state.entities.filter(
      (e) => e.owner === 1 && e.kind === "turret",
    ),
  ).toHaveLength(0);

  // Return to menu, switch to Hard, and verify Hard behavior + persisted setup.
  await page.getByRole("button", { name: "Main menu", exact: true }).click();
  await expect(normalBtn).toHaveAttribute("aria-pressed", "true");
  await hardBtn.click();
  await expect(normalBtn).toHaveAttribute("aria-pressed", "false");
  await expect(hardBtn).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(2400));
  const hardSnap = await page.evaluate(() => window.__BAC__!.snapshot());
  expect(hardSnap.state.difficulty).toBe("hard");
  expect(
    hardSnap.state.entities.filter((e) => e.owner === 1 && e.kind === "turret")
      .length,
  ).toBeGreaterThanOrEqual(1);
  expect(
    hardSnap.state.entities.filter(
      (e) => e.owner === 1 && e.kind === "harvester",
    ).length,
  ).toBe(3);
  expect(hardSnap.state.players[1].upgrades["sentinel-weapons"]).toBeDefined();

  // Restarting a Hard match preserves Hard difficulty in authoritative state.
  await restartFromPause(page);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const restarted = await page.evaluate(() => window.__BAC__!.snapshot());
  expect(restarted.state.difficulty).toBe("hard");

  // Returning to menu keeps Hard toggled on.
  await page.getByRole("button", { name: "Main menu", exact: true }).click();
  await expect(hardBtn).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});
