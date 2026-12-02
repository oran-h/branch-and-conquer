/**
 * Shot colours by side (#493): the same blue and red as the health bars, so
 * a shot reads as "mine" or "the enemy's" like everything else. Every weapon
 * draws what flies (tracer, trail, smoke, projectile) in its side's colour;
 * explosions keep their fire colours.
 */
export const TEAM_SHOT = [0x89c9de, 0xf18c78] as const;
