import { describe, expect, it } from "vitest";
import { createGame } from "../../packages/simulation/src";
import { RECORDS_KEY } from "../../apps/web/src/records";
import { SETTINGS_KEY } from "../../apps/web/src/settings";
import {
  SAVE_KEY,
  clearSave,
  deleteSavedGame,
  saveGame,
  saveSlotStore,
  type SaveStore,
} from "../../apps/web/src/saved-game";

// #721: deleting one saved-match slot from the main menu. The storage
// boundary removes exactly the slot the player confirmed, or nothing.

/** A browser-like store holding every key the game writes. */
function browserStore(entries: Record<string, string> = {}) {
  const items = new Map(Object.entries(entries));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  } satisfies SaveStore & { items: Map<string, string> };
}

function savedText(seed: number): string {
  const store = browserStore();
  expect(saveGame(createGame(seed), store, 1)).toBe(true);
  return store.items.get(SAVE_KEY)!;
}

const SETTINGS = '{"sound":false}';
const RECORDS = '{"skirmish":{"fastestWin":1234}}';

function bothSlots() {
  const first = savedText(1);
  const second = savedText(2);
  const store = browserStore({
    [SAVE_KEY]: first,
    [`${SAVE_KEY}-2`]: second,
    [SETTINGS_KEY]: SETTINGS,
    [RECORDS_KEY]: RECORDS,
  });
  return { first, second, store };
}

describe("deleting one save slot", () => {
  it("removes only Slot 2, keeping Slot 1, settings and personal bests", () => {
    const { first, second, store } = bothSlots();
    expect(deleteSavedGame(second, saveSlotStore(2, store))).toBe("deleted");
    expect([...store.items]).toEqual([
      [SAVE_KEY, first],
      [SETTINGS_KEY, SETTINGS],
      [RECORDS_KEY, RECORDS],
    ]);
  });

  it("removes only Slot 1, keeping Slot 2 under its own key", () => {
    const { first, second, store } = bothSlots();
    expect(deleteSavedGame(first, saveSlotStore(1, store))).toBe("deleted");
    expect(store.items.has(SAVE_KEY)).toBe(false);
    expect(store.items.get(`${SAVE_KEY}-2`)).toBe(second);
    expect(store.items.get(SETTINGS_KEY)).toBe(SETTINGS);
    expect(store.items.get(RECORDS_KEY)).toBe(RECORDS);
  });

  it("deletes unreadable data without loading it", () => {
    const store = browserStore({ [`${SAVE_KEY}-2`]: "{nope" });
    expect(deleteSavedGame("{nope", saveSlotStore(2, store))).toBe("deleted");
    expect(store.items.size).toBe(0);
  });

  it("refuses when the slot changed since the player confirmed", () => {
    const { first, second, store } = bothSlots();
    const slot2 = saveSlotStore(2, store);
    expect(deleteSavedGame(first, slot2)).toBe("changed");
    expect(store.items.get(`${SAVE_KEY}-2`)).toBe(second);
    store.items.delete(`${SAVE_KEY}-2`);
    expect(deleteSavedGame(second, slot2)).toBe("changed");
    expect(store.items.get(SAVE_KEY)).toBe(first);
  });

  it("reports a storage failure and leaves every key as it was", () => {
    const { second, store } = bothSlots();
    const before = [...store.items];
    const refusesRemove: SaveStore = {
      ...store,
      removeItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    };
    const refusesRead: SaveStore = {
      ...store,
      getItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    };
    expect(deleteSavedGame(second, saveSlotStore(2, refusesRemove))).toBe(
      "unavailable",
    );
    expect(deleteSavedGame(second, saveSlotStore(2, refusesRead))).toBe(
      "unavailable",
    );
    expect(deleteSavedGame(second, undefined)).toBe("unavailable");
    expect([...store.items]).toEqual(before);
  });

  it("clearSave reports whether the slot was removed", () => {
    const store = browserStore({ [SAVE_KEY]: "x" });
    expect(clearSave(store)).toBe(true);
    expect(store.items.has(SAVE_KEY)).toBe(false);
    expect(clearSave(undefined)).toBe(false);
    expect(
      clearSave({
        ...store,
        removeItem: () => {
          throw new Error("blocked");
        },
      }),
    ).toBe(false);
  });
});
