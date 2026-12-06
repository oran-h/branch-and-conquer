import { expect, test } from "vitest";
import {
  PinchGesture,
  handleTouchCameraDrag,
  type TouchPress,
} from "../../apps/web/src/input/phone-mode";

type Finger = Parameters<PinchGesture["update"]>[0];
const finger = (x: number, y: number, isDown = true) =>
  ({ x, y, isDown }) as Finger;

const press = (onGround: boolean): TouchPress => ({
  x: 100,
  y: 100,
  onGround,
  dragging: false,
  lastX: 100,
  lastY: 100,
});
const panned: [number, number][] = [];
const camera = {
  panByScreenDelta: (dx: number, dy: number) => panned.push([dx, dy]),
};

test("a small finger movement is still a tap and pans nothing", () => {
  const p = press(true);
  panned.length = 0;
  handleTouchCameraDrag(p, { x: 105, y: 104 }, camera);
  expect(p.dragging).toBe(false);
  expect(panned).toEqual([]);
});

test("a drag from empty ground pans by the finger's movement after the slop", () => {
  const p = press(true);
  panned.length = 0;
  handleTouchCameraDrag(p, { x: 130, y: 100 }, camera);
  expect(p.dragging).toBe(true);
  handleTouchCameraDrag(p, { x: 150, y: 90 }, camera);
  expect(panned).toEqual([[20, -10]]);
});

test("a drag that began on a unit is not a tap and does not pan", () => {
  const p = press(false);
  panned.length = 0;
  handleTouchCameraDrag(p, { x: 130, y: 100 }, camera);
  handleTouchCameraDrag(p, { x: 150, y: 90 }, camera);
  expect(p.dragging).toBe(true);
  expect(panned).toEqual([]);
});

test("a pinch zooms by the change in finger distance toward their midpoint", () => {
  const pinch = new PinchGesture();
  expect(pinch.update(finger(0, 0), finger(100, 0))).toBeUndefined();
  const spread = pinch.update(finger(0, 0), finger(200, 0));
  expect(spread?.factor).toBe(2);
  expect(spread?.center).toEqual({ x: 100, y: 0 });
  expect(pinch.update(finger(50, 0), finger(150, 0))?.factor).toBe(0.5);
});

test("lifting a finger ends the pinch until two fingers are down again", () => {
  const pinch = new PinchGesture();
  pinch.update(finger(0, 0), finger(100, 0));
  expect(pinch.update(finger(0, 0), finger(100, 0, false))).toBeUndefined();
  expect(pinch.update(finger(0, 0), finger(300, 0))).toBeUndefined();
  expect(pinch.update(finger(0, 0), finger(150, 0))?.factor).toBe(0.5);
});

test("reset forgets the last pinch, so a new one starts from its own spacing", () => {
  const pinch = new PinchGesture();
  pinch.update(finger(0, 0), finger(100, 0));
  expect(pinch.update(finger(0, 0), finger(200, 0))?.factor).toBe(2);
  pinch.reset();
  expect(pinch.update(finger(0, 0), finger(60, 0))).toBeUndefined();
  expect(pinch.update(finger(0, 0), finger(90, 0))?.factor).toBe(1.5);
});
