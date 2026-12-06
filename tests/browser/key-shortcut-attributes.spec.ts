import { expect, test } from "@playwright/test";

/** Buttons that must expose their key, by id, with the key they show. */
const EXPECTED: Record<string, string> = {
  pause: "Space",
  "replay-toggle": "Space",
  home: "H",
  "select-army": "G",
  "select-idle-combat": "Shift+G",
  "attack-move": "E",
  stop: "X",
  "hold-position": "Shift+X",
  camouflage: "V",
  "produce-soldier": "R",
  "produce-tank": "T",
  "produce-harvester": "C",
  "clear-obstacle": "C",
  "build-turret": "F",
  "build-sniper-tower": "Q",
  "build-port": "Z",
  ...Object.fromEntries(
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`control-group-${n}`, String(n)]),
  ),
};

test("every button that shows a key hint exposes the same key with aria-keyshortcuts (#476)", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#pause").waitFor({ state: "attached" });
  const buttons = await page.evaluate(() =>
    [...document.querySelectorAll("button")]
      .filter((button) => button.querySelector("kbd"))
      .map((button) => ({
        id: button.id,
        hint: button.querySelector("kbd")!.textContent!.trim(),
        shortcut: button.getAttribute("aria-keyshortcuts"),
      })),
  );
  // The attribute matches the visible hint (ARIA writes the spacebar "Space"
  // and the ⇧ symbol "Shift+").
  for (const { id, hint, shortcut } of buttons)
    expect(shortcut?.toLowerCase(), id).toBe(
      hint.replace("⇧", "Shift+").toLowerCase(),
    );
  // Guard against the check passing because the hints went missing.
  const byId = Object.fromEntries(buttons.map((b) => [b.id, b.shortcut]));
  for (const [id, key] of Object.entries(EXPECTED))
    expect(byId[id], id).toBe(key);
});
