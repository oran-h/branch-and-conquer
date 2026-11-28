import { expect, it } from "vitest";
import { DEFINITIONS } from "../../packages/content/src";
import { PRESENTATION } from "../../apps/web/src/art/presentation";
import { burstSound } from "../../apps/web/src/rendering/burst-sound";

it("plays one sound for every three Machine Gunner shots, and every shot for other weapons", () => {
  const cooldown = DEFINITIONS["machine-gunner"].weapon!.cooldown;
  const every = PRESENTATION["machine-gunner"].soundEvery;
  expect(every).toBe(3);
  const shots = Array.from({ length: 12 }, (_, i) => 30 + i * cooldown);
  const heard = shots.filter((tick) => burstSound(tick, cooldown, every));
  expect(heard).toHaveLength(4);
  // Other weapons keep a sound on every shot.
  const sentinel = DEFINITIONS.soldier.weapon!.cooldown;
  expect(
    [0, 15, 30, 45].every((tick) =>
      burstSound(tick, sentinel, PRESENTATION.soldier.soundEvery),
    ),
  ).toBe(true);
});
