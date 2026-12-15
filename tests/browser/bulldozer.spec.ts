import { expect, test } from "@playwright/test";
import { acceptedCommands } from "./keyboard-match";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import type * as SessionModule from "../../apps/web/src/game/session";

test("Bulldozer can be produced, toggles Clear obstacle mode, and removes a rock sprite", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();

  // Select headquarters and queue a Bulldozer.
  await page.locator("#home").click();
  await page.locator("#production-group-toggle-vehicles").click();
  await page.locator("#produce-bulldozer").click();
  await page.evaluate(() => window.__BAC__!.advance(110));

  const rockTexture = await page.evaluate(async () => {
    const path = "/src/art/units3d/index.ts";
    const { GRANITE_SHEET } = await import(/* @vite-ignore */ path);
    return GRANITE_SHEET.texture as string;
  });
  const countRockSprites = () =>
    page.evaluate(async (texture) => {
      const scenePath = "/src/game/create-renderer.ts";
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ scenePath
      );
      return battle.children.list
        .filter(
          (child): child is Phaser.GameObjects.Image => child.type === "Image",
        )
        .filter((image) => image.texture.key === texture).length;
    }, rockTexture);

  const rockCountBefore = await countRockSprites();
  expect(rockCountBefore).toBeGreaterThan(0);

  // Select the newly produced Bulldozer and verify the Clear obstacle button & shortcut.
  const dozerId = await page.evaluate(async () => {
    const sessionPath = "/src/game/session.ts";
    const { view }: typeof SessionModule = await import(
      /* @vite-ignore */ sessionPath
    );
    const dozer = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "bulldozer",
    );
    if (!dozer) return null;
    view.selected = [dozer.id];
    return dozer.id;
  });
  expect(dozerId).not.toBeNull();

  const clearButton = page.locator("#clear-obstacle");
  await expect(clearButton).toBeVisible();
  await clearButton.click();
  await expect(clearButton).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(clearButton).toHaveAttribute("aria-pressed", "false");

  // Attack move requires a combat unit; a lone Bulldozer disarms it.
  // Keep the Bulldozer selected too, so both targeting modes are available.
  await page.evaluate(async (id) => {
    const sessionPath = "/src/game/session.ts";
    const { view }: typeof SessionModule = await import(
      /* @vite-ignore */ sessionPath
    );
    const sentinel = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    view.selected = [id, sentinel.id];
  }, dozerId!);
  await expect(page.locator("#attack-move")).toBeEnabled();

  // The last targeting shortcut owns the next battlefield click.
  const ground = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.keyboard.press("c");
  await expect(clearButton).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("e");
  await expect(clearButton).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#attack-move")).toHaveClass(/active/);
  await page.mouse.click(ground.x + 90, ground.y);
  await expect
    .poll(async () => (await acceptedCommands(page)).at(-1))
    .toBe("attack-move");
  await page.keyboard.press("e");
  await page.keyboard.press("c");
  await expect(clearButton).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#attack-move")).not.toHaveClass(/active/);
  await page.mouse.click(ground.x + 90, ground.y);
  await expect(page.locator("#message")).toHaveText(
    "Choose a rock obstacle or enemy trench to clear.",
  );
  await page.keyboard.press("Escape");

  await page.evaluate(async (id) => {
    const sessionPath = "/src/game/session.ts";
    const { view }: typeof SessionModule = await import(
      /* @vite-ignore */ sessionPath
    );
    view.selected = [id];
  }, dozerId!);

  // Stage the Bulldozer on open ground next to a real map rock.
  const rock = await page.evaluate(
    async ({ id, texture }) => {
      const sessionPath = "/src/game/session.ts";
      const { view }: typeof SessionModule = await import(
        /* @vite-ignore */ sessionPath
      );
      const dozer = view.state.entities.find((e) => e.id === id)!;
      const { terrain, width } = view.state.map;
      const scenePath = "/src/game/create-renderer.ts";
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ scenePath
      );
      const drawnRocks = new Set(
        battle.children.list
          .filter(
            (child): child is Phaser.GameObjects.Image =>
              child.type === "Image",
          )
          .filter((image) => image.texture.key === texture)
          .map(
            (image) =>
              Math.floor(image.y / 40) * width + Math.floor(image.x / 40),
          ),
      );
      const index = terrain.findIndex(
        (tile, i) =>
          tile === 1 &&
          i % width > 0 &&
          terrain[i - 1] === 0 &&
          drawnRocks.has(i),
      );
      if (index < 0)
        throw new Error("Expected a rock with an open western neighbour");
      const tileX = index % width,
        tileY = Math.floor(index / width);
      dozer.x = (tileX - 0.5) * 1000;
      dozer.y = (tileY + 0.5) * 1000;
      return { index, tileX, tileY, width, height: view.state.map.height };
    },
    { id: dozerId!, texture: rockTexture },
  );

  const minimap = (await page.locator("#minimap").boundingBox())!;
  await page.mouse.click(
    minimap.x + (minimap.width * (rock.tileX + 0.5)) / rock.width,
    minimap.y + (minimap.height * (rock.tileY + 0.5)) / rock.height,
  );
  await page.locator("#selection-description").scrollIntoViewIfNeeded();
  await page.evaluate(
    async ({ id, tileX, tileY }) => {
      const sessionPath = "/src/game/session.ts";
      const { issue }: typeof SessionModule = await import(
        /* @vite-ignore */ sessionPath
      );
      if (!issue({ type: "clear-obstacle", entityIds: [id], tileX, tileY }))
        throw Error("Expected clear order to be accepted");
    },
    { id: dozerId!, tileX: rock.tileX, tileY: rock.tileY },
  );

  // Advance halfway through clearing and verify live progress description.
  await page.evaluate(() => window.__BAC__!.advance(30));
  await expect(page.locator("#selection-description")).toContainText(
    "Clearing obstacle",
  );

  await page.screenshot({
    path: test.info().outputPath("bulldozer-clearing.png"),
  });

  // Finish clearing and verify terrain tile + Phaser rock sprite are removed.
  await page.evaluate(() => window.__BAC__!.advance(40));
  const tile = await page.evaluate(async (index) => {
    const sessionPath = "/src/game/session.ts";
    const { view }: typeof SessionModule = await import(
      /* @vite-ignore */ sessionPath
    );
    return view.state.map.terrain[index];
  }, rock.index);
  expect(tile).toBe(0);
  await expect.poll(countRockSprites).toBe(rockCountBefore - 1);
  expect(errors).toEqual([]);
});
