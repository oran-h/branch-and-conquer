import type { EntityKind } from "@bac/shared";

/** A weapon whose every shot bursts on impact instead of hitting one target. */
export interface SplashProfile {
  /**
   * Blast radius around the target's position, in world units. Every enemy
   * unit whose body, or building whose footprint, reaches inside it takes the
   * shooter's full damage. The shooter's own side is never damaged.
   */
  radius: number;
}

/** Kinds whose shots explode. Every other weapon hits only its target. */
export const SPLASH: Partial<Record<EntityKind, SplashProfile>> = {
  grenadier: { radius: 750 },
};
