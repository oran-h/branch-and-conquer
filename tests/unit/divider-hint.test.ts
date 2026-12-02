import { describe, expect, it } from "vitest";
import {
  DIVIDER_HINT_KEY,
  dividerHintMarkup,
  dividerHintSeen,
  markDividerHintSeen,
} from "../../apps/web/src/ui/divider-hint";

function memoryStore() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("Command panel divider hint (#788)", () => {
  it("is shown once per browser", () => {
    const store = memoryStore();
    expect(dividerHintSeen(store)).toBe(false);
    markDividerHintSeen(store);
    expect(store.data.get(DIVIDER_HINT_KEY)).toBe("1");
    expect(dividerHintSeen(store)).toBe(true);
  });

  it("treats missing or blocked storage as not seen, without throwing", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(dividerHintSeen(undefined)).toBe(false);
    expect(dividerHintSeen(blocked)).toBe(false);
    expect(() => markDividerHintSeen(blocked)).not.toThrow();
  });

  it("keeps the description for assistive technology and hides the visual copy from it", () => {
    const markup = dividerHintMarkup();
    expect(markup).toContain('id="sidebar-divider-help"');
    expect(markup).toMatch(/Home or a double-click restores/);
    expect(markup).toMatch(/id="sidebar-divider-hint"[^>]*aria-hidden="true"/);
    expect(markup).not.toContain("aria-live");
  });
});
