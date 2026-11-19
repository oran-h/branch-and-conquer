import type { UnitKind } from "@bac/shared";

/** Most units of a kind one player may have at once, counting the queue. */
export const UNIT_LIMIT: Partial<Record<UnitKind, number>> = { commander: 1 };

/** Rally Cry reaches friendly combat units within this distance (5 tiles). */
export const RALLY_CRY_RADIUS = 5000;
/** How long rallied units fire faster (8 s). */
export const RALLY_CRY_TICKS = 160;
/** Ticks before the Commander can rally again (45 s). */
export const RALLY_CRY_COOLDOWN_TICKS = 900;
/** Rallied units reload in this percentage of their normal time. */
export const RALLY_CRY_RELOAD_PERCENT = 60;
