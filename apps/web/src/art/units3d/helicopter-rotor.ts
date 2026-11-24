/**
 * Where the Attack Helicopter's main rotor is drawn over its baked sprite
 * (#328), as shares of the sprite's display size so they follow any zoom.
 *
 * Derived from the model and the bake (tools/sprite-baker): the model is
 * 2.64 units long and fitted to 1.25 units (scale 0.4735) in a frame that
 * shows 1.44 units, and the camera looks down at 55°. The rotor hub is 0.91
 * units above the model's base, so it appears 0.91 × 0.4735 × cos 55° / 1.44
 * of the frame above the sprite's origin; the blades reach 1.15 model units.
 * The mast stands at the centre of the model's ground plan, so the hub is
 * straight above the origin at every heading.
 */
export const HELICOPTER_ROTOR = {
  hubLift: 0.172,
  radius: 0.378,
  /** A horizontal circle seen from a 55° camera: its height is sin 55° of its width. */
  squash: Math.sin((55 * Math.PI) / 180),
} as const;

/** The bake's camera tilt and fit, from tools/sprite-baker (bake.js, sheets.js). */
const PITCH = (55 * Math.PI) / 180;
/** Model units shown across a frame: `half` 0.72 on each side. */
const FRAME_UNITS = 1.44;
/** The model is 2.64 units long, fitted to 1.25. */
const MODEL_SCALE = 1.25 / 2.64;
/** The model's lowest point, which the bake stands on the ground. */
const MODEL_BASE = 0.01;
const STEP = (Math.PI * 2) / 16;

/**
 * The tail rotor's centre and blade reach in model units (x to the side, y up,
 * z along the body, nose towards +z), from make-helicopter-model.mjs
 * (`TAIL_HUB`, `TAIL_RADIUS`). Its blades turn in the vertical plane along
 * the boom.
 */
export const HELICOPTER_TAIL_ROTOR = {
  hub: [0.08, 0.66, -1.13],
  radius: 0.19,
} as const;

type Offset = { x: number; y: number };

/**
 * Where a point of the model appears in a sheet frame, relative to the
 * sprite's origin and as shares of its display size, for frame `frame`
 * (heading `frame` × 22.5°). Follows the bake: the model turned by the yaw
 * `yawForFacing` gives that heading, then seen by an orthographic camera
 * looking down at 55°. `y` is the height above the model's base.
 */
export function projectModelPoint(
  frame: number,
  [x, y, z]: readonly [number, number, number],
): Offset {
  const facing = frame * STEP;
  const ground = Math.atan2(
    Math.sin(facing) / Math.sin(PITCH),
    Math.cos(facing),
  );
  const yaw = Math.PI / 2 - ground;
  const sx = x * Math.cos(yaw) + z * Math.sin(yaw);
  const sz = -x * Math.sin(yaw) + z * Math.cos(yaw);
  const k = MODEL_SCALE / FRAME_UNITS;
  return {
    x: sx * k,
    y: (sz * Math.sin(PITCH) - y * Math.cos(PITCH)) * k,
  };
}

/**
 * The tail rotor as drawn over sheet frame `frame`: its centre, and the two
 * screen vectors of one blade's reach along the boom (`along`) and straight
 * up (`up`), all as shares of the display size. A blade at angle `a` reaches
 * `along × cos a + up × sin a` from the centre, so the blades trace an ellipse
 * that is a full disc seen side-on and a thin upright line seen nose-on.
 */
export function tailRotorPlacement(frame: number): {
  hub: Offset;
  along: Offset;
  up: Offset;
} {
  const [x, y, z] = HELICOPTER_TAIL_ROTOR.hub;
  const r = HELICOPTER_TAIL_ROTOR.radius;
  return {
    hub: projectModelPoint(frame, [x, y - MODEL_BASE, z]),
    along: projectModelPoint(frame, [0, 0, r]),
    up: projectModelPoint(frame, [0, r, 0]),
  };
}
