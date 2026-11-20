import { describe, expect, it } from "vitest";
import {
  restoredZoom,
  sameView,
  ViewBookmark,
  type CameraView,
} from "../../apps/web/src/camera/view-bookmark";

const fight: CameraView = { center: { x: 1200, y: 300 }, zoom: 0.81 };
const home: CameraView = { center: { x: 260, y: 540 }, zoom: 0.81 };

describe("view bookmark (#130)", () => {
  it("remembers the view a jump to headquarters leaves, then forgets it once used", () => {
    const bookmark = new ViewBookmark();
    expect(bookmark.recordJump(fight, home)).toBe(true);
    expect(bookmark.take()).toEqual(fight);
    expect(bookmark.take()).toBeNull();
  });

  it("keeps the first bookmark when H is pressed again at headquarters", () => {
    const bookmark = new ViewBookmark();
    bookmark.recordJump(fight, home);
    // Second H: the view was already centred on headquarters, so nothing moved.
    expect(bookmark.recordJump(home, home)).toBe(false);
    expect(bookmark.take()).toEqual(fight);
  });

  it("replaces the bookmark when a later jump leaves a different view", () => {
    const bookmark = new ViewBookmark();
    bookmark.recordJump(fight, home);
    const elsewhere = { center: { x: 900, y: 900 }, zoom: 1 };
    expect(bookmark.recordJump(elsewhere, home)).toBe(true);
    expect(bookmark.take()).toEqual(elsewhere);
  });

  it("saves nothing when the jump does not move the view (no headquarters)", () => {
    const bookmark = new ViewBookmark();
    expect(bookmark.recordJump(fight, fight)).toBe(false);
    expect(bookmark.take()).toBeNull();
  });

  it("is cleared by a restart", () => {
    const bookmark = new ViewBookmark();
    bookmark.recordJump(fight, home);
    bookmark.clear();
    expect(bookmark.take()).toBeNull();
  });

  it("stores a copy, so later camera changes cannot alter it", () => {
    const bookmark = new ViewBookmark();
    const before = { center: { x: 10, y: 20 }, zoom: 1 };
    bookmark.recordJump(before, home);
    before.center.x = 999;
    expect(bookmark.take()).toEqual({ center: { x: 10, y: 20 }, zoom: 1 });
  });

  it("treats centres under half a pixel apart at the same zoom as the same view", () => {
    expect(sameView(fight, { ...fight, center: { x: 1200.4, y: 299.6 } })).toBe(
      true,
    );
    expect(sameView(fight, { ...fight, center: { x: 1200.5, y: 300 } })).toBe(
      false,
    );
    expect(sameView(fight, { ...fight, zoom: 0.9 })).toBe(false);
  });

  it("restores the saved zoom within the current limits", () => {
    expect(restoredZoom(0.81, 0.42, 1.6)).toBe(0.81);
    expect(restoredZoom(0.3, 0.42, 1.6)).toBe(0.42);
    expect(restoredZoom(2, 0.42, 1.6)).toBe(1.6);
  });
});
