import { beforeAll, describe, expect, it } from "vitest";
import { orderHotkey } from "../../apps/web/src/ui/order-art";

// #962: the key hint on an order tile must not become part of the button's
// accessible name ("E Attack move"); the key is announced by aria-keyshortcuts.

/** Every order tile that shows a key hint, as its full button markup. */
let tiles: string[] = [];

beforeAll(async () => {
  // The order markup imports modules that show the build label, which Vite
  // defines for the app.
  (globalThis as { __BUILD_INFO__?: unknown }).__BUILD_INFO__ = {
    version: "test",
    revision: "0000000",
  };
  const { moreOrdersMarkup, primaryOrdersMarkup } =
    await import("../../apps/web/src/ui/more-orders");
  const markup = primaryOrdersMarkup() + moreOrdersMarkup();
  tiles = (markup.match(/<button\b[\s\S]*?<\/button>/g) ?? []).filter((b) =>
    b.includes("unit-hotkey"),
  );
});

const idOf = (button: string) => /id="([^"]+)"/.exec(button)![1]!;

describe("order tile key hints (#962)", () => {
  it("hides the hint from assistive technology", () => {
    expect(orderHotkey("E")).toBe(
      '<kbd class="unit-hotkey" aria-hidden="true">E</kbd>',
    );
  });

  it("covers the tiles that show a key", () => {
    expect(tiles.map(idOf)).toEqual(
      expect.arrayContaining([
        "attack-move",
        "patrol",
        "stop",
        "hold-position",
      ]),
    );
  });

  it("keeps each tile's name starting with its label and declares the key", () => {
    for (const button of tiles) {
      const id = idOf(button);
      expect(button, id).toMatch(/^<button\b[^>]*\saria-keyshortcuts="[^"]+"/);
      // Before the visible label, only aria-hidden content may appear, so the
      // accessible name starts with the label ("Attack move", "Stop", ...).
      const beforeLabel = button
        .slice(button.indexOf(">") + 1, button.indexOf("<strong>"))
        .replace(
          /<kbd class="unit-hotkey" aria-hidden="true">[^<]*<\/kbd>/g,
          "",
        )
        .replace(
          /<span class="unit-symbol" aria-hidden="true">[\s\S]*?<\/svg><\/span>/g,
          "",
        );
      expect(beforeLabel, id).toBe("");
    }
  });
});
