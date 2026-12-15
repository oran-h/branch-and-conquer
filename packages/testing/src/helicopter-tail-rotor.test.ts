import { describe, expect, it } from "vitest";
import {
  HELICOPTER_ROTOR,
  projectModelPoint,
  tailRotorPlacement,
} from "../../../apps/web/src/art/units3d/helicopter-rotor";

/** Where the Attack Helicopter's spinning tail rotor is drawn (#328). */
describe("helicopter tail rotor placement", () => {
  it("projects like the bake: the main hub matches the reviewed main rotor lift", () => {
    for (let frame = 0; frame < 16; frame++) {
      const hub = projectModelPoint(frame, [0, HELICOPTER_ROTOR.hubHeight, 0]);
      expect(hub.x).toBeCloseTo(0, 9);
      expect(-hub.y).toBeCloseTo(HELICOPTER_ROTOR.hubLift, 3);
    }
  });

  it("puts the tail hub behind the body, opposite the heading shown", () => {
    for (const frame of [0, 2, 4, 5, 8, 11, 12, 15]) {
      const { hub } = tailRotorPlacement(frame);
      // From the mast at the tail hub's height, the tail lies along the
      // boom: the reverse of the frame's screen heading, give or take the
      // hub's small offset to the side.
      const mast = projectModelPoint(frame, [0, 0.65, 0]);
      const back = Math.atan2(hub.y - mast.y, hub.x - mast.x);
      const heading = (frame * Math.PI * 2) / 16;
      const turn = Math.atan2(
        Math.sin(back - heading - Math.PI),
        Math.cos(back - heading - Math.PI),
      );
      expect(Math.abs(turn), `frame ${frame}`).toBeLessThan(0.25);
      expect(Math.hypot(hub.x - mast.x, hub.y - mast.y)).toBeGreaterThan(0.2);
    }
  });

  it("shows the blade disc side-on and edge-on as the heading turns", () => {
    // Heading right (frame 0): the boom runs across the screen, a full disc.
    const side = tailRotorPlacement(0);
    expect(Math.abs(side.along.x)).toBeGreaterThan(0.05);
    expect(side.up.x).toBeCloseTo(0, 9);
    // Heading down the screen (frame 4): seen from behind, an upright line.
    const end = tailRotorPlacement(4);
    expect(end.along.x).toBeCloseTo(0, 9);
    expect(end.up.x).toBeCloseTo(0, 9);
  });
});
