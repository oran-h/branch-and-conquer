import { describe, expect, it } from "vitest";
import {
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  SIDEBAR_WIDTH_KEY,
  clampSidebarWidth,
  loadSidebarWidth,
  maxSidebarWidth,
  parseSidebarWidth,
  productionColumns,
  saveSidebarWidth,
} from "../../apps/web/src/ui/sidebar-width";

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe("Command panel width", () => {
  it("keeps the panel between its limits at the supported desktop sizes", () => {
    expect(clampSidebarWidth(100, 1920)).toBe(MIN_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(2000, 1920)).toBe(MAX_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(400.4, 1366)).toBe(400);
    expect(clampSidebarWidth(2000, 1366)).toBe(MAX_SIDEBAR_WIDTH);
  });

  it("leaves the battlefield its minimum width in a narrow window", () => {
    expect(maxSidebarWidth(1024)).toBe(384);
    expect(clampSidebarWidth(480, 1024)).toBe(384);
    // Never below the panel minimum, even when the window is tiny.
    expect(maxSidebarWidth(700)).toBe(MIN_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(480, 700)).toBe(MIN_SIDEBAR_WIDTH);
  });

  it("keeps three tiles per row at default widths and adds columns as it widens", () => {
    expect(productionColumns(260)).toBe(3);
    expect(productionColumns(308)).toBe(3);
    expect(productionColumns(336)).toBe(3);
    expect(productionColumns(400)).toBe(4);
    expect(productionColumns(MAX_SIDEBAR_WIDTH)).toBe(5);
  });

  it("ignores missing, corrupt and out-of-range stored widths", () => {
    expect(parseSidebarWidth(null)).toBeNull();
    expect(parseSidebarWidth("")).toBeNull();
    expect(parseSidebarWidth("wide")).toBeNull();
    expect(parseSidebarWidth("Infinity")).toBeNull();
    expect(parseSidebarWidth(String(MIN_SIDEBAR_WIDTH - 1))).toBeNull();
    expect(parseSidebarWidth(String(MAX_SIDEBAR_WIDTH + 1))).toBeNull();
    expect(parseSidebarWidth("372.6")).toBe(373);
  });

  it("remembers a chosen width and forgets it on reset", () => {
    const store = memoryStore();
    expect(loadSidebarWidth(store)).toBeNull();
    saveSidebarWidth(420, store);
    expect(store.data.get(SIDEBAR_WIDTH_KEY)).toBe("420");
    expect(loadSidebarWidth(store)).toBe(420);
    saveSidebarWidth(null, store);
    expect(store.data.has(SIDEBAR_WIDTH_KEY)).toBe(false);
    expect(loadSidebarWidth(store)).toBeNull();
  });

  it("survives storage that throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadSidebarWidth(broken)).toBeNull();
    expect(() => saveSidebarWidth(400, broken)).not.toThrow();
    expect(() => saveSidebarWidth(null, broken)).not.toThrow();
  });
});
