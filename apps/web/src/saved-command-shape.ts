import {
  RALLY_CATEGORIES,
  RECON_MAX_WAYPOINTS,
  RECON_MIN_WAYPOINTS,
  isConstructibleKind,
  isUnitKind,
  isUnitUpgradeKind,
  isUpgradeKind,
} from "@bac/content";
import {
  isSandboxOpponentSetting,
  validScatteredTargets,
} from "@bac/simulation";
import {
  isSniperTargetPriority,
  TILE,
  type GameCommand,
  type GameState,
  type RallyCategory,
} from "@bac/shared";

/**
 * What each field of a saved pending command must be (issue #147). A pending
 * command can be scheduled up to 1200 ticks ahead, so the trial step that
 * `parseSavedGame` runs never executes it: a malformed one (a `move` whose
 * destination is null) would load, then fail when its tick arrives, after the
 * live match was already replaced. This checks only the shape. It does not
 * re-run the engine's stateful checks (affordability, ownership, fog), which
 * accepted the command once and would count a reserved cost twice.
 */
type FieldRule =
  | "id"
  | "optionalId"
  | "ids"
  | "optionalBoolean"
  | "optionalTrue"
  | "optionalSandboxOpponent"
  | "point"
  | "optionalPoint"
  | "tileX"
  | "tileY"
  | "tunnelTile"
  | "route"
  | "strikeTargets"
  | "station"
  | "unitKind"
  | "nullableUnitKind"
  | "constructibleKind"
  | "upgrade"
  | "sniperPriority"
  | "unitUpgrade"
  | "reorderDirection"
  | "rallyCategory"
  | "optionalRallyCategory";

type CommandType = GameCommand["type"];
/** The fields of one command variant besides the common ones. */
type CommandField<T extends CommandType> = Exclude<
  keyof (GameCommand & { type: T }),
  "type" | "playerId" | "tick"
>;

/**
 * One entry per command type, one rule per field. Typed against
 * `GameCommand`, so adding a command type or a field to the shared union
 * fails to compile until this table says what it must look like.
 */
const COMMAND_SHAPES: {
  [T in CommandType]: { [F in CommandField<T>]-?: FieldRule };
} = {
  "build-tunnel": { start: "tunnelTile", end: "tunnelTile" },
  "enter-tunnel": { entityIds: "ids", entranceId: "id" },
  "place-mine": { sentinelId: "id" },
  "combat-stim": { entityIds: "ids" },
  "base-blast": { headquartersId: "id" },
  "storm-strike": { beaconId: "id", tileX: "tileX", tileY: "tileY" },
  "dig-trench": { sentinelId: "id", tileX: "tileX", tileY: "tileY" },
  "fill-trench": { sentinelId: "id", tileX: "tileX", tileY: "tileY" },
  "scattered-airstrike": { headquartersId: "id", targets: "strikeTargets" },
  airstrike: { headquartersId: "id", tileX: "tileX", tileY: "tileY" },
  "smoke-screen": { headquartersId: "id", tileX: "tileX", tileY: "tileY" },
  "iron-curtain": { headquartersId: "id", tileX: "tileX", tileY: "tileY" },
  "launch-drone": { headquartersId: "id", tileX: "tileX", tileY: "tileY" },
  "launch-recon": { headquartersId: "id", route: "route" },
  scan: { headquartersId: "id" },
  move: {
    entityIds: "ids",
    destination: "point",
    lineEnd: "optionalPoint",
    queued: "optionalBoolean",
  },
  "attack-move": {
    entityIds: "ids",
    destination: "point",
    lineEnd: "optionalPoint",
    queued: "optionalBoolean",
  },
  patrol: { entityIds: "ids", destination: "point" },
  "set-ambush": { entityIds: "ids", center: "point" },
  "cancel-ambush": { entityIds: "ids" },
  "freeze-shot": { trooperId: "id", targetId: "id" },
  attack: { entityIds: "ids", targetId: "id" },
  escort: { entityIds: "ids", targetId: "id" },
  harvest: { entityIds: "ids", depositId: "id" },
  "clear-obstacle": { entityIds: "ids", tileX: "tileX", tileY: "tileY" },
  "build-pontoon": { entityIds: "ids", tileX: "tileX", tileY: "tileY" },
  "return-cargo": { harvesterId: "id" },
  board: { entityIds: "ids", transportId: "id" },
  "enter-repair-depot": { entityIds: "ids", depotId: "id" },
  "enter-garrison": { entityIds: "ids", garrisonId: "id" },
  capture: { entityIds: "ids", buildingId: "id" },
  infiltrate: { entityIds: "ids", refineryId: "id" },
  "attack-garrison": { entityIds: "ids", garrisonId: "id" },
  "exit-garrison": { garrisonId: "id" },
  unload: { entityIds: "ids" },
  rearm: { entityIds: "ids" },
  stop: { entityIds: "ids" },
  scatter: { entityIds: "ids" },
  "hold-position": { entityIds: "ids" },
  camouflage: { entityIds: "ids" },
  "board-cable-car": { station: "station", entityIds: "ids" },
  sell: { entityIds: "ids" },
  "upgrade-unit": { upgrade: "unitUpgrade", entityIds: "ids" },
  produce: { headquartersId: "id", kind: "unitKind" },
  "set-repeat": { headquartersId: "id", kind: "nullableUnitKind" },
  cancel: { headquartersId: "id", productionId: "optionalId" },
  "reorder-production": {
    headquartersId: "id",
    productionId: "id",
    adjacentId: "id",
    direction: "reorderDirection",
  },
  build: { buildingKind: "constructibleKind", tileX: "tileX", tileY: "tileY" },
  "cancel-build": { buildingId: "id" },
  repair: { buildingId: "id" },
  research: { headquartersId: "id", upgrade: "upgrade" },
  "sniper-priority": { buildingId: "id", priority: "sniperPriority" },
  "set-rally": {
    headquartersId: "id",
    destination: "point",
    category: "optionalRallyCategory",
  },
  "clear-rally": { headquartersId: "id", category: "rallyCategory" },
  // A Sandbox is never saved (#725); the shape keeps the table complete.
  "sandbox-settings": {
    opponent: "optionalSandboxOpponent",
    unlimitedCredits: "optionalBoolean",
    revealMap: "optionalTrue",
  },
};

const int = (value: unknown, min = 0): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min;

function fieldOk(rule: FieldRule, value: unknown, state: GameState): boolean {
  const { width, height } = state.map;
  const record = (value ?? {}) as Record<string, unknown>;
  switch (rule) {
    case "id":
      return int(value, 1);
    case "optionalId":
      return value === undefined || int(value);
    case "ids":
      // The engine accepts 1 to 200 units per order.
      return (
        Array.isArray(value) &&
        value.length >= 1 &&
        value.length <= 200 &&
        value.every((id) => int(id, 1))
      );
    case "optionalBoolean":
      return value === undefined || typeof value === "boolean";
    case "optionalTrue":
      return value === undefined || value === true;
    case "optionalSandboxOpponent":
      return value === undefined || isSandboxOpponentSetting(value);
    case "point":
      // A world position inside the battlefield, as validateCommand requires.
      return (
        typeof value === "object" &&
        int(record.x) &&
        record.x < width * TILE &&
        int(record.y) &&
        record.y < height * TILE
      );
    case "optionalPoint":
      return (
        value === undefined ||
        (typeof value === "object" &&
          value !== null &&
          int(record.x) &&
          record.x < width * TILE &&
          int(record.y) &&
          record.y < height * TILE)
      );
    case "tileX":
      return int(value) && value < width;
    case "tileY":
      return int(value) && value < height;
    case "tunnelTile":
      return (
        typeof value === "object" &&
        int(record.tileX) &&
        record.tileX < width &&
        int(record.tileY) &&
        record.tileY < height
      );
    case "strikeTargets":
      return validScatteredTargets(state, value);
    case "route":
      // A recon drone's waypoints (#370): 2 to 4 tiles on the battlefield,
      // each exactly { tileX, tileY }, as validateCommand requires.
      return (
        Array.isArray(value) &&
        value.length >= RECON_MIN_WAYPOINTS &&
        value.length <= RECON_MAX_WAYPOINTS &&
        value.every((tile: unknown) => {
          if (!tile || typeof tile !== "object" || Array.isArray(tile))
            return false;
          const t = tile as Record<string, unknown>;
          return (
            Object.keys(t).length === 2 &&
            int(t.tileX) &&
            t.tileX < width &&
            int(t.tileY) &&
            t.tileY < height
          );
        })
      );
    case "station":
      return value === 0 || value === 1;
    case "reorderDirection":
      return value === "up" || value === "down";
    case "rallyCategory":
      return RALLY_CATEGORIES.includes(value as RallyCategory);
    case "optionalRallyCategory":
      return (
        value === undefined || RALLY_CATEGORIES.includes(value as RallyCategory)
      );
    case "unitKind":
      return isUnitKind(value);
    case "nullableUnitKind":
      return value === null || isUnitKind(value);
    case "constructibleKind":
      return isConstructibleKind(value);
    case "upgrade":
      return isUpgradeKind(value);
    case "sniperPriority":
      return isSniperTargetPriority(value);
    case "unitUpgrade":
      return isUnitUpgradeKind(value);
  }
}

/**
 * Whether `command` has the shape its type requires: a known type, exactly
 * its fields (the engine refuses unexpected ones) and a valid value in each.
 */
export function commandShapeOk(state: GameState, command: unknown): boolean {
  if (!command || typeof command !== "object" || Array.isArray(command))
    return false;
  const fields = command as Record<string, unknown>;
  const type = fields.type;
  if (typeof type !== "string" || !Object.hasOwn(COMMAND_SHAPES, type))
    return false;
  const rules = COMMAND_SHAPES[type as CommandType] as Record<
    string,
    FieldRule
  >;
  const allowed = new Set(["type", "playerId", "tick", ...Object.keys(rules)]);
  if (Object.keys(fields).some((key) => !allowed.has(key))) return false;
  return Object.entries(rules).every(([field, rule]) =>
    fieldOk(rule, fields[field], state),
  );
}
