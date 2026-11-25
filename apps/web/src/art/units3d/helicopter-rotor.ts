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
  /** Main rotor mast height in model units above y = 0 (tools/render-studio/roster-3d.js). */
  hubHeight: 1.06,
  hubLift: (1.06 * Math.cos((42 * Math.PI) / 180)) / 4.76,
  radius: 0.34,
  /** A horizontal circle seen from our unified 42° camera: height is sin 42° of width. */
  squash: Math.sin((42 * Math.PI) / 180),
} as const;

/** Unified 42° bake camera tilt and fit from tools/render-studio/bake-roster.js. */
const PITCH = (42 * Math.PI) / 180;
/** Model units shown across a frame: `frustum` 2.38 on each side. */
const FRAME_UNITS = 4.76;
const MODEL_SCALE = 1;
const MODEL_BASE = 0;
const STEP = (Math.PI * 2) / 16;

export const HELICOPTER_TAIL_ROTOR = {
  hub: [0.06, 0.78, -2.14],
  radius: 0.3,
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
