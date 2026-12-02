import { expect, test } from "vitest";
import { DEFINITIONS } from "../../packages/content/src/index";
import type { EntityKind } from "../../packages/shared/src/index";
import {
  observedShooter,
  UNKNOWN_SHOT,
  WEAPON_PROFILES,
} from "../../apps/web/src/soundscape/weapon-profiles";

test("every armed kind has a distinct signature, and non-firing kinds are silent", () => {
  expect(Object.keys(WEAPON_PROFILES).sort()).toEqual(
    Object.keys(DEFINITIONS).sort(),
  );
  const signatures = new Set<string>();
  for (const kind of Object.keys(DEFINITIONS) as EntityKind[]) {
    const profile = WEAPON_PROFILES[kind];
    if (!DEFINITIONS[kind].weapon) expect(profile, kind).toBeNull();
    else {
      expect(profile?.length, kind).toBeGreaterThan(0);
      const signature = JSON.stringify(profile);
      expect(signatures.has(signature), kind).toBe(false);
      signatures.add(signature);
      expect(profile).not.toEqual(UNKNOWN_SHOT);
    }
  }
});

test("hidden source remains neutral even with stale cached metadata; dead observed source retains its profile", () => {
  const known = new Map<number, EntityKind>([
    [0, "tank"],
    [42, "soldier"],
  ]);
  const hit = { shooterKind: "artillery" } as NonNullable<
    Parameters<typeof observedShooter>[0]["hit"]
  >;
  expect(observedShooter({ entityId: 0, hit }, known)).toBeUndefined();
  expect(observedShooter({ entityId: 42 }, known)).toBe("soldier");
  expect(observedShooter({ entityId: 43, hit }, known)).toBe("artillery");
  expect(observedShooter({ entityId: 44 }, known)).toBeUndefined();
});
