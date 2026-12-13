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

describe("alert jumps keep the view before the first U (#641)", () => {
  const army: CameraView = { center: { x: 400, y: 400 }, zoom: 1.2 };
  const alertA: CameraView = { center: { x: 1500, y: 300 }, zoom: 1.2 };
  const alertB: CameraView = { center: { x: 2600, y: 900 }, zoom: 1.2 };

  it("U, a newer alert, U, B returns to the original view and zoom", () => {
    const bookmark = new ViewBookmark();
    expect(bookmark.recordAlertJump(army, alertA)).toBe(true);
    // The camera has not moved since the first U: B still offers the army.
    expect(bookmark.recordAlertJump(alertA, alertB)).toBe(true);
    expect(bookmark.take()).toEqual(army);
    expect(bookmark.take()).toBeNull();
  });

  it("a third alert in the same run still returns to the original view", () => {
    const bookmark = new ViewBookmark();
    const alertC: CameraView = { center: { x: 300, y: 1800 }, zoom: 1.2 };
    bookmark.recordAlertJump(army, alertA);
    bookmark.recordAlertJump(alertA, alertB);
    bookmark.recordAlertJump(alertB, alertC);
    expect(bookmark.take()).toEqual(army);
  });

  it("U again at the same alert moves nothing and keeps the original view", () => {
    const bookmark = new ViewBookmark();
    bookmark.recordAlertJump(army, alertA);
    expect(bookmark.recordAlertJump(alertA, alertA)).toBe(false);
    expect(bookmark.recordAlertJump(alertA, alertB)).toBe(true);
    expect(bookmark.take()).toEqual(army);
  });

  it("panning or zooming after U makes the next U save the new view", () => {
    const bookmark = new ViewBookmark();
    bookmark.recordAlertJump(army, alertA);
    const panned: CameraView = { center: { x: 1700, y: 350 }, zoom: 1.2 };
    expect(bookmark.recordAlertJump(panned, alertB)).toBe(true);
    expect(bookmark.take()).toEqual(panned);

    bookmark.recordAlertJump(army, alertA);
    const zoomed: CameraView = { center: alertA.center, zoom: 1.5 };
    bookmark.recordAlertJump(zoomed, alertB);
    expect(bookmark.take()).toEqual(zoomed);
  });

  it("another jump between two U presses ends the run, as before", () => {
    const bookmark = new ViewBookmark();
    bookmark.recordAlertJump(army, alertA);
    // H, a feed line, a flag or a group jump saves the alert view, as today.
    expect(bookmark.recordJump(alertA, home)).toBe(true);
    bookmark.recordAlertJump(home, alertB);
    expect(bookmark.take()).toEqual(home);
  });

  it("B ends the run: the next U saves the view B returned to", () => {
    const bookmark = new ViewBookmark();
    bookmark.recordAlertJump(army, alertA);
    expect(bookmark.take()).toEqual(army);
    // B put the camera back on the army, and no alert run is in progress.
    bookmark.recordAlertJump(army, alertB);
    bookmark.recordAlertJump(alertB, alertA);
    expect(bookmark.take()).toEqual(army);
    // A restart clears both the bookmark and the run.
    bookmark.recordAlertJump(army, alertA);
    bookmark.clear();
    expect(bookmark.recordAlertJump(alertA, alertB)).toBe(true);
    expect(bookmark.take()).toEqual(alertA);
  });

  it("stores copies, so later camera changes cannot alter the run", () => {
    const bookmark = new ViewBookmark();
    const before = { center: { x: 10, y: 20 }, zoom: 1 };
    const landing = { center: { x: 900, y: 20 }, zoom: 1 };
    bookmark.recordAlertJump(before, landing);
    landing.center.x = 950;
    // The camera really moved after U, so this U is a new run.
    bookmark.recordAlertJump(landing, alertB);
    expect(bookmark.take()).toEqual({ center: { x: 950, y: 20 }, zoom: 1 });
  });
});
