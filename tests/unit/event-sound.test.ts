import { afterEach, expect, test, vi } from "vitest";
import type { BattleEvent, EntityKind } from "../../packages/shared/src";
import { sound } from "../../apps/web/src/audio";
import { playFiringSound } from "../../apps/web/src/soundscape/weapon-player";
import { playObservedEventSound } from "../../apps/web/src/soundscape/event-sound";
import { DEFINITIONS } from "../../packages/content/src";

vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../apps/web/src/soundscape/weapon-player", () => ({
  playFiringSound: vi.fn(),
}));
afterEach(() => vi.clearAllMocks());

const known = new Map<number, EntityKind>([
  [42, "iron-dome"],
  [0, "tank"],
]);
// Plain positional events only: a delivery carries its own presentation
// fields, so it is not built by this factory.
type PositionalEvent = Exclude<
  BattleEvent["type"],
  "delivered" | "credits-stolen"
>;

const event = (type: PositionalEvent): BattleEvent => ({
  type,
  tick: 10,
  entityId: 42,
  owner: 0,
  from: { x: 1000, y: 1000 },
  to: { x: 2000, y: 1000 },
});

test.each(["shot", "intercept", "airstrike-intercepted"] as const)(
  "%s uses the observed firing kind, including the Iron Dome plane interception",
  (type) => {
    playObservedEventSound(event(type), known);
    expect(playFiringSound).toHaveBeenCalledExactlyOnceWith("iron-dome");
    expect(sound).not.toHaveBeenCalled();
  },
);

test("an observed Freeze Shot launch plays the Cryo Trooper's firing cue", () => {
  playObservedEventSound(
    event("freeze-launch"),
    new Map<number, EntityKind>([[42, "cryo-trooper"]]),
  );
  expect(playFiringSound).toHaveBeenCalledExactlyOnceWith("cryo-trooper");
  expect(sound).not.toHaveBeenCalled();
});

test("redacted interception stays neutral despite a stale cached source", () => {
  playObservedEventSound(
    { ...event("airstrike-intercepted"), entityId: 0 },
    known,
  );
  expect(playFiringSound).toHaveBeenCalledExactlyOnceWith(undefined);
});

test.each(["wreck-impact", "strike-drone-impact", "destroyed"] as const)(
  "%s preserves the destruction cue",
  (type) => {
    playObservedEventSound(event(type), known);
    expect(sound).toHaveBeenCalledExactlyOnceWith("destroyed");
    expect(playFiringSound).not.toHaveBeenCalled();
  },
);

test.each(["shot", "storm-impact"] as const)(
  "underground %s events remain silent on the surface",
  (type) => {
    playObservedEventSound({ ...event(type), tunnelId: 1 }, known);
    expect(sound).not.toHaveBeenCalled();
    expect(playFiringSound).not.toHaveBeenCalled();
  },
);

test("produced keeps the interface cue", () => {
  playObservedEventSound(event("produced"), known);
  expect(sound).toHaveBeenCalledExactlyOnceWith("produced");
});

test("the observed Machine Gunner keeps one firing cue per three shots", () => {
  const kinds = new Map<number, EntityKind>([[42, "machine-gunner"]]);
  for (let shot = 0; shot < 12; shot++)
    playObservedEventSound(
      {
        ...event("shot"),
        tick: 30 + shot * DEFINITIONS["machine-gunner"].weapon!.cooldown,
      },
      kinds,
    );
  expect(playFiringSound).toHaveBeenCalledTimes(4);
  expect(
    vi
      .mocked(playFiringSound)
      .mock.calls.every(([kind]) => kind === "machine-gunner"),
  ).toBe(true);
  expect(sound).not.toHaveBeenCalled();
});

test("a dead observed gunner keeps its cadence while a redacted source stays neutral", () => {
  const hit = { shooterKind: "machine-gunner" } as NonNullable<
    BattleEvent["hit"]
  >;
  playObservedEventSound({ ...event("shot"), tick: 3, hit }, new Map());
  expect(playFiringSound).not.toHaveBeenCalled();
  playObservedEventSound(
    { ...event("shot"), tick: 3, hit, entityId: 0 },
    new Map<number, EntityKind>([[0, "machine-gunner"]]),
  );
  expect(playFiringSound).toHaveBeenCalledExactlyOnceWith(undefined);
});

test.each(["intercept", "airstrike-intercepted"] as const)(
  "%s does not inherit ordinary-shot burst throttling",
  (type) => {
    playObservedEventSound(
      { ...event(type), tick: 3 },
      new Map<number, EntityKind>([[42, "machine-gunner"]]),
    );
    expect(playFiringSound).toHaveBeenCalledExactlyOnceWith("machine-gunner");
  },
);

test("storm impacts retain main's combat sound", () => {
  playObservedEventSound(event("storm-impact"), known);
  expect(sound).toHaveBeenCalledExactlyOnceWith("storm");
  expect(playFiringSound).not.toHaveBeenCalled();
});

test.each(["jet-ski", "warship"] as const)(
  "%s shots use their observed naval firing profile",
  (kind) => {
    playObservedEventSound(
      event("shot"),
      new Map<number, EntityKind>([[42, kind]]),
    );
    expect(playFiringSound).toHaveBeenCalledExactlyOnceWith(kind);
    expect(sound).not.toHaveBeenCalled();
  },
);

test("a theft has no cue of its own; the event feed tells it (#830)", () => {
  playObservedEventSound(
    { ...event("produced"), type: "credits-stolen", amount: 120 },
    known,
  );
  expect(sound).not.toHaveBeenCalled();
  expect(playFiringSound).not.toHaveBeenCalled();
});
