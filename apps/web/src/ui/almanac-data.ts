import { pieceStats } from "./piece-stats";
import {
  TICKS_PER_SECOND,
  TILE,
  type ArmorClass,
  type EntityKind,
  type WeaponClass,
} from "@bac/shared";
import {
  ARMOR_LABELS,
  BASE_PRICE_HARVESTERS,
  THIEF_STEAL_CAP,
  THIEF_STEAL_PERCENT,
  DRONE_INFANTRY_IMPACT,
  DAMAGE_PERCENT,
  DEFINITIONS,
  FOOTPRINT,
  cargoCapacity,
  HARVEST_AMOUNT,
  HARVEST_TICKS,
  HEADQUARTERS_CLEARANCE_TILES,
  HARVESTER_PRICE_STEP,
  HARVEST_CAPACITY,
  HEALERS,
  OBSTACLE_CLEAR_TICKS,
  REFINERY_RADIUS_TILES,
  REPAIR_STATIONS,
  isBuildingKind,
  isConstructibleKind,
  SCAN_COST,
  SCAN_TICKS,
  STORM_CHARGE_TICKS,
  STORM_RADIUS_TILES,
  TUNNEL_TILE_COST,
  TUNNEL_BUILD_TICKS_PER_TILE,
  isHarvester,
  SELL_REFUND_RATIO,
  WEAPON_LABELS,
} from "@bac/content";
import { canTarget } from "@bac/simulation";
import { weaponNote } from "./damage-class-text";
import { countWord } from "./number-words";

/**
 * Almanac entries derived from the merged content definitions, so new kinds
 * appear automatically and numbers never drift from the game. Values are
 * converted for players: ticks → seconds, world units → tiles.
 */

export interface AlmanacStat {
  label: string;
  value: string;
}

export interface AlmanacEntry {
  kind: EntityKind;
  name: string;
  group: "Troops" | "Buildings";
  /** When and why to use it: the first thing a player reads. */
  role: string;
  /** Three or four numbers that drive the buying decision. */
  headline: AlmanacStat[];
  /** The remaining figures, for players who want to compare closely. */
  details: AlmanacStat[];
  /** How to read a figure that could mislead, shown with the details. */
  note?: string;
}

/**
 * Decision-oriented role text. Kinds without an entry fall back to their
 * definition's description, so adding a unit never breaks the almanac;
 * contributors adding a kind should add a role sentence here.
 */
const ROLES: Partial<Record<EntityKind, string>> = {
  "jet-ski":
    "A fast, affordable naval scout and raider. Its Sentinel fires a rifle at ships and shore targets, but its light hull cannot trade shots with a Gunboat. Built only at a Port in Naval Warfare.",
  warship:
    "Your heavy naval assault ship. Costs more than the other boats and builds slowly, but heavy armor and a long-range cannon help it break coastal defenses. Escort it with faster ships. Built only at a Port in Naval Warfare.",
  soldier:
    "Your core ground fighter. Cheap and quick to build: mass them to attack, hold ground or escort Harvesters, and pair them with Flak Trucks against air raids.",
  tank: "Your heavy ground hitter. Costs over three times as much as a Sentinel and takes three times as long to build, but takes much more damage and lands far heavier shots: lead an assault with it or break a turret, and bring anti-air escort against flyers. Keep its front toward the enemy: direct shots at its rear hit twice as hard as at its front, so a second squad that reaches its flank or rear wins the trade. While moving, it crushes enemy foot soldiers it touches along its path, including shielded ones. Infantry can escape its path or shelter in trenches; friendly and contained units and Attack Dogs are safe. Standing still never crushes.",
  "anti-tank-drone":
    "Flies over terrain. Right-click an enemy Tank for a single-target hit, or an enemy Sentinel, Shielded Sentinel or Medic to hit a cluster of infantry. Flak Trucks and Turrets can shoot it down; the drone is consumed on contact.",
  "shielded-sentinel": `A durable ground Sentinel variant. Its ${DEFINITIONS["shielded-sentinel"].shield}-point shield never recharges and overflow damages health, making it ideal for absorbing the opening volley.`,
  aircraft:
    "A heavy gunship that flies over rocks, buildings and ground units and fires rocket salvos that also hit the enemies next to its target. It hunts unescorted Tanks and Harvesters well, and fights other flyers with a weaker chin gun. General ground units cannot shoot it down: units and defenses with air listed in their Targets row, such as Flak Trucks, Gunboats and Turrets, can answer it, and mines and airstrikes miss it. When it is shot down it spins to the ground, and the falling wreck damages everything beneath it, yours included.",
  "flak-truck":
    "Your mobile anti-air escort. Fast enough to travel with ground armies and long-ranged enough to shut down Attack Helicopters, Anti-Tank Drones and Strike Drones. It hits air targets only and has light armor, so ground units and RPG Soldiers can eliminate it to open your force to air raids.",
  uav: `A high-flying watcher with a strike: send it to an area and it circles there, revealing what it overflies. It never fires by itself: right-click a ground target and it spends one of its ${DEFINITIONS.uav.munitions!.load} munitions per shot. When they run out it flies home, rearms at your headquarters and returns to its circle; Return to rearm sends it early. Only Attack Helicopters and Iron Domes can reach it.`,
  "troop-transport": `A fast, fragile, unarmed jeep that carries up to ${countWord(DEFINITIONS["troop-transport"].transport!.capacity)} Sentinels across the map. Right-click it with Sentinels selected and they walk aboard; select it and press Unload to put them down on free tiles around it. It never fights, and if it is destroyed its Sentinels come out with half their health, or are lost if there is no room.`,
  artillery:
    "A mobile siege gun that can hit the enemy base from friendly territory. Right-click an enemy to prioritize it during the long reload cycle.",
  "machine-gunner":
    "Holds a line against infantry. Once it has stood still for a moment it sets up and fires a stream of rounds that outshoots a Sentinel rush, from a little farther away. It cannot fire on the move and must set up again after every move, its rounds glance off a Tank's heavy armor, and a Tank outranges it, so catch it moving or bring vehicles.",
  medic:
    "Keeps your ground squad alive. It shoots ground enemies from behind the Sentinels, and every shot heals the most wounded troops in its circle. Between fights—or when raided from the air—it keeps treating the wounded.",
  engineer:
    "Turns the enemy's defenses against them. A cheap, slow, unarmed foot soldier that captures an enemy building once it is below half health: right-click it, and the first Engineer to arrive is used up and the building changes sides with its health. It cannot take the headquarters, a tunnel entrance or a building still under construction, and a tower taken on enemy ground cannot be sold there. Weaken the target first and escort the Engineers.",
  // The Thief (#830): a raid on the economy, separate from capture.
  thief: `Raids the enemy economy. A cheap, fragile, unarmed foot soldier: right-click a completed enemy Refinery and it slips inside, taking ${THIEF_STEAL_PERCENT}% of that player's credits, up to ${THIEF_STEAL_CAP}, and is used up. If they have nothing, it waits beside the Refinery until they do. Any armed unit or an Attack Dog stops it on the way, so guard your Refineries. It never captures buildings; that is the Engineer's job.`,
  "attack-dog": `A cheap, fast, fragile dog that bites enemy infantry. A bite does little damage but pins the soldier for ${DEFINITIONS["attack-dog"].pin!.ticks / TICKS_PER_SECOND} seconds: it cannot move, though it keeps firing. Then no dog can pin that soldier again for ${DEFINITIONS["attack-dog"].pin!.immunityTicks / TICKS_PER_SECOND} seconds. Send it at a dangerous infantry unit so your troops can focus it down or slip past; it never bites vehicles or buildings.`,
  "rpg-soldier":
    "Hunts vehicles. Its rockets hit only Tanks, Flak Trucks, Artillery and Harvesters by themselves, and buildings when you order it, but it never fires at infantry, so keep Sentinels around it. It outranges a Tank yet reloads slowly: a Tank that charges it, or infantry, still wins.",
  "cryo-trooper":
    "Use Freeze Shot from a standstill to stop one enemy ground unit temporarily.",
  grenadier:
    "Breaks up crowds. Each grenade bursts on its target and hurts every enemy in the blast, units and buildings alike, but never your own troops. It throws as far as a Sentinel shoots, while Tanks, Medics, Turrets, Sniper Towers and Artillery outrange it, and it reloads slowly, so send it at clustered infantry and keep it away from Tanks and defenses.",
  harvester:
    "Your income. Gathers crystals and delivers them automatically, so each extra Harvester raises your credits per minute. It cannot fight, so protect it.",
  bulldozer: `Heavy engineering vehicle. Right-click a rock obstacle or enemy trench (or press C) to clear it after ${countWord(OBSTACLE_CLEAR_TICKS / TICKS_PER_SECOND)} seconds of work. Opens routes for vehicles; troops in a cleared trench stay put and lose cover. Unarmed, so escort it near the front.`,
  "pontoon-bridgelayer":
    "Tactical bridging vehicle. Deploys temporary floating pontoon bridges across narrow water channels so ground forces can flank or bypass destroyed crossings. Unarmed and vulnerable while deploying.",
  "heavy-harvester": `The Harvester 3000 Pro Max, a Heavy Harvester. It carries ${countWord(cargoCapacity("heavy-harvester") / HARVEST_CAPACITY)} loads per trip, so it makes fewer of the slow trips to a far crystal field, and its heavy armor shrugs off rifle fire. It is slower and much more expensive, and it fills up no faster than a Harvester, so close to your base a regular Harvester earns as much for far less.`,
  headquarters:
    "Your base. Produces every unit and receives crystal deliveries. If it falls, the match is lost.",
  "observation-tower":
    "Eyes, not guns. It reveals a wide circle around it once built, so a raid on your Harvesters or base is seen well before it arrives. It cannot fight back, so put it where your army can answer what it spots. What it has revealed stays revealed after it falls.",
  "repair-depot": `A ${FOOTPRINT["repair-depot"] * 2 + 1}×${FOOTPRINT["repair-depot"] * 2 + 1} hangar, big enough for an Artillery, that keeps your vehicles in the fight. Right-click it with damaged Tanks, Harvesters or other ground vehicles: one at a time drives in, is repaired for free out of sight, and drives out whole while the rest wait beside it. Build it away from the front: a vehicle inside is lost if the Depot falls.`,
  "crystal-extractor": `An exposed money machine. Build it within ${DEFINITIONS["crystal-extractor"].extractor!.rangeTiles} tiles of a crystal field no other extractor mines, and once finished it takes ${DEFINITIONS["crystal-extractor"].extractor!.amount} crystals from that field every ${DEFINITIONS["crystal-extractor"].extractor!.intervalTicks / TICKS_PER_SECOND} seconds and credits them straight away, with no Harvester trips. It never moves to another field: when its field is empty it stands depleted, so sell it then. It costs a lot and cannot flee, so guard it or expect raids.`,
  refinery:
    "A forward drop-off for your Harvesters. Build near crystals to shorten their trips and escort them if the expansion is exposed.",
  turret:
    "A fixed gun that guards your base against both ground and air. Place it where attacks arrive; it provides baseline base anti-air, though Flak Trucks outrange and out-damage it against flyers, and a large enough ground group still overwhelms it.",
  "storm-beacon": `Your late-game trump card. Once built it charges for ${countWord(STORM_CHARGE_TICKS / (60 * TICKS_PER_SECOND))} minutes, then calls a lightning storm on any ${STORM_RADIUS_TILES * 2 + 1}×${STORM_RADIUS_TILES * 2 + 1} square of the map. Both sides see its countdown and the marked square, so the enemy can scatter, or rush to destroy it first.`,
  "iron-dome":
    "The answer to the air. One shot destroys an Attack Helicopter, and it shoots down an enemy airstrike's plane, so the plane drops no more missiles (any already falling still land). The plane arrives from the enemy's side, so place it toward that approach: it protects what lies behind it. It cannot hit anything on the ground, so pair it with a Turret or Sentinels.",
  gunboat:
    "Holds the river. Its cannon fires at surface targets and helicopters that fly within range. It deals reduced damage to air targets. Keep Gunboats together to protect them from helicopter raids.",
  "sniper-tower":
    "A lookout that covers far more ground than a Turret. It picks off lone raiders before they get close, which suits guarding Harvesters, but its long reload leaves an opening: a group that rushes it between shots destroys it.",
  wall: "A passive, destructible barrier occupying one tile. Adjacent segments can redirect ground units while leaving a route open. Aircraft can fly over them.",
};

const seconds = (ticks: number) => {
  const value = ticks / TICKS_PER_SECOND;
  return `${Number.isInteger(value) ? value : value.toFixed(1)} s`;
};
const tiles = (world: number) => {
  const value = world / TILE;
  return `${Number.isInteger(value) ? value : value.toFixed(1)} tiles`;
};
/** Side length of a building's square footprint, e.g. "3×3 tiles". */
const footprint = (half: number) => {
  const side = half * 2 + 1;
  return side === 1 ? "1 tile" : `${side}×${side} tiles`;
};
const oneDecimal = (value: number) =>
  Number.isInteger(value) ? String(value) : value.toFixed(1);

/**
 * How weapon classes differ from full damage against `armor`, e.g. "Rifles
 * deal 50% and cannons deal 125% of their damage against heavy armor.", or
 * undefined when every weapon deals full damage to it. `except` leaves out
 * the piece's own weapon, which its weapon note already covers.
 */
export function armorNote(
  armor: ArmorClass,
  except?: WeaponClass | null,
): string | undefined {
  const changed = (Object.keys(DAMAGE_PERCENT) as WeaponClass[])
    .filter(
      (weapon) => weapon !== except && DAMAGE_PERCENT[weapon][armor] !== 100,
    )
    .map(
      (weapon) =>
        `${WEAPON_LABELS[weapon].toLowerCase()}s deal ${DAMAGE_PERCENT[weapon][armor]}%`,
    );
  if (!changed.length) return undefined;
  // "a and b", or "a, b and c" once three weapon classes differ (#393).
  const list =
    changed.length > 1
      ? `${changed.slice(0, -1).join(", ")} and ${changed.at(-1)}`
      : changed[0]!;
  const text = `${list} of their damage against ${ARMOR_LABELS[armor].toLowerCase()} armor.`;
  return text[0]!.toUpperCase() + text.slice(1);
}

const ALL_KINDS = Object.keys(DEFINITIONS) as EntityKind[];
/**
 * One flying, one high-flying (the UAV, #589) and one ground kind, used to
 * ask `canTarget` about each.
 */
const AIR_KIND = ALL_KINDS.find(
  (kind) =>
    DEFINITIONS[kind].layer === "air" && !DEFINITIONS[kind].highAltitude,
);
const HIGH_KIND = ALL_KINDS.find((kind) => DEFINITIONS[kind].highAltitude);
const GROUND_KIND = ALL_KINDS.find(
  (kind) => (DEFINITIONS[kind].layer ?? "ground") === "ground",
);

/**
 * Which layers a piece's weapon reaches, e.g. "Ground and air" or "Ground
 * only", asked through the simulation's own `canTarget` so the Almanac never
 * disagrees with combat (#390). Undefined when the game has no flying kind,
 * since the distinction would then mean nothing.
 */
export function targetsLabel(kind: EntityKind): string | undefined {
  if (!AIR_KIND || !GROUND_KIND) return undefined;
  const ground = canTarget({ kind }, { kind: GROUND_KIND });
  const air = canTarget({ kind }, { kind: AIR_KIND });
  // Only a few weapons reach the high-flying UAV, so the row names it.
  const high =
    HIGH_KIND !== undefined && canTarget({ kind }, { kind: HIGH_KIND });
  if (ground && air) return high ? "Ground, air and UAV" : "Ground and air";
  if (ground) return "Ground only";
  if (air) return high ? "Air and UAV" : "Air only";
  return undefined;
}

/** Damage per second for kinds that can fire; undefined otherwise. */
export function damagePerSecond(kind: EntityKind): number | undefined {
  const weapon = DEFINITIONS[kind].weapon;
  return weapon && (weapon.damage * TICKS_PER_SECOND) / weapon.cooldown;
}

/** The escalating price of harvest units (#278), from the content rule. */
function harvestPriceNote(): string {
  return `Your first ${countWord(BASE_PRICE_HARVESTERS)} harvest units (Harvesters and Heavy Harvesters, alive, queued or inside a Repair Depot) cost their base price; beyond that the price rises by +◆${HARVESTER_PRICE_STEP} for each further one. Losing, selling or cancelling one lowers the price again. Selling refunds at most ${SELL_REFUND_RATIO * 100}% of the base price, whatever you paid.`;
}

export function almanacEntry(kind: EntityKind): AlmanacEntry {
  const def = DEFINITIONS[kind];
  const isUnit = def.category === "unit";
  const headline: AlmanacStat[] = pieceStats(kind);
  if (def.shield > 0)
    headline.push({ label: "Shield", value: String(def.shield) });
  const details: AlmanacStat[] = [];
  let note: string | undefined;
  const dps = damagePerSecond(kind);

  if (def.behavior === "intercept") {
    headline.push({
      label: "Infantry impact",
      value: `${DRONE_INFANTRY_IMPACT.directFraction * 100}% max health`,
    });
    details.push({
      label: "Infantry splash",
      value: `${DRONE_INFANTRY_IMPACT.splashFraction * 100}% max health each, up to ${DRONE_INFANTRY_IMPACT.maxNeighbors} additional enemies`,
    });
    note =
      "An infantry impact can hit nearby observed enemy infantry on the same tile or any adjoining tile, including diagonals. Shields absorb damage first.";
  } else if (def.weapon && dps !== undefined) {
    headline.push(
      { label: "Damage / s", value: oneDecimal(dps) },
      { label: "Range", value: tiles(def.weapon.range) },
    );
    const targets = targetsLabel(kind);
    if (targets) headline.push({ label: "Targets", value: targets });
    details.push({
      label: "Time between shots",
      value: seconds(def.weapon.cooldown),
    });
    details.push({ label: "Weapon", value: WEAPON_LABELS[def.weapon.class] });
    const heal = HEALERS[kind];
    if (heal) {
      details.push(
        {
          label: "Heal per shot",
          value: `${heal.amount} to ${heal.maxTargets} allies`,
        },
        { label: "Heal radius", value: tiles(heal.radius) },
      );
      note = `Each shot, and each treatment between fights, heals the ${heal.maxTargets} most wounded friendly units within ${tiles(heal.radius)}. A unit can be healed once every ${seconds(heal.lockoutTicks)}, so extra Medics spread their healing instead of stacking it. A Medic heals itself only when another wounded ally is nearby.`;
    }
  } else if (def.behavior === "harvest") {
    // Economic units show what they earn, not zero combat figures.
    headline.push(
      { label: "Load", value: String(cargoCapacity(kind)) },
      {
        label: "Gather rate",
        value: `${oneDecimal((HARVEST_AMOUNT * TICKS_PER_SECOND) / HARVEST_TICKS)}/s`,
      },
    );
    details.push({
      label: "Fills a load in",
      value: seconds((cargoCapacity(kind) / HARVEST_AMOUNT) * HARVEST_TICKS),
    });
    note = `Gather rate counts only time spent at a deposit. Travel to the nearest reachable drop-off takes extra time, so income is lower the farther the crystals are. ${harvestPriceNote()}`;
  }

  details.push({ label: "Armor", value: ARMOR_LABELS[def.armor] });
  if (kind === "headquarters")
    note = `Map scan costs ◆ ${SCAN_COST} and reveals the whole battlefield, including enemy units, for ${seconds(SCAN_TICKS)} without permanently exploring ground or giving Artillery a spotter.`;
  if (def.movement) {
    details.push({
      label: "Speed",
      value: `${oneDecimal((def.movement.speed * TICKS_PER_SECOND) / TILE)} tiles / s`,
    });
  }
  // How far it reveals the battlefield through the fog of war.
  details.push({ label: "Sight", value: tiles(def.vision) });
  if (def.cost > 0)
    headline.push({
      label: isHarvester(kind) ? "Base cost" : "Cost",
      value: `◆ ${def.cost}`,
    });
  if (kind === "tunnel-entrance") {
    headline.push({
      label: "Cost",
      value: `${TUNNEL_TILE_COST} credits / underground block`,
    });
    details.push({
      label: "Build time",
      value: `${seconds(TUNNEL_BUILD_TICKS_PER_TILE)} / underground block`,
    });
    note =
      "Both entrances share the route's construction time and remain protected from enemy attacks until both finish. Either side's Sentinels and Medics can then enter.";
  } else if (def.buildTicks > 0)
    details.push({ label: "Build time", value: seconds(def.buildTicks) });
  if (isBuildingKind(kind))
    details.push({ label: "Footprint", value: footprint(FOOTPRINT[kind]) });
  if (kind === "crystal-extractor") {
    const rules = def.extractor!;
    details.push({
      label: "Extracts",
      value: `${rules.amount} crystals / ${seconds(rules.intervalTicks)}`,
    });
    details.push({ label: "Field reach", value: `${rules.rangeTiles} tiles` });
  }
  if (kind === "refinery") {
    details.push({
      label: "Deposit radius",
      value: `${REFINERY_RADIUS_TILES} tiles`,
    });
    note =
      "Build on explored ground in your territory connected to your headquarters near explored, active crystals. A completed Refinery accepts crystals after the deposit runs dry. It can be repaired at its outpost or sold while on your territory.";
  }
  if (isConstructibleKind(kind)) {
    // Territory (#365): buildings go on the player's own connected ground.
    details.push({ label: "Build on", value: "Your connected territory" });
    note =
      kind === "refinery"
        ? note
        : kind === "port"
          ? `Build it on explored, owned ground touching water. Normally the ground must connect to headquarters. In Naval Warfare, Sentinels can secure a disconnected island coast; its Port also trains Harvesters and receives their crystals. Ships sail only on the water joined to the Port, and the placement hint shows that water's size. Once finished, it repairs your damaged ships within ${REPAIR_STATIONS.port!.radius / TILE} tiles for free.`
          : `Build it on open ground in your territory connected to your headquarters, keeping ${HEADQUARTERS_CLEARANCE_TILES} tiles clear around the headquarters so units can leave it.`;
  }

  // Counter information sits with the class rows it explains: damage per shot
  // is before armor, from the weapon's side, then the piece's own armor.
  const counters = [
    def.weapon ? weaponNote(def.weapon.class) : undefined,
    armorNote(def.armor, def.weapon?.class ?? null),
  ].filter((text): text is string => text !== undefined);
  for (const counter of counters) note = note ? `${note} ${counter}` : counter;

  return {
    kind,
    name: def.name,
    group: isUnit ? "Troops" : "Buildings",
    role: ROLES[kind] ?? `${def.description}.`,
    headline,
    details,
    ...(note ? { note } : {}),
  };
}

/** Every kind in the game, troops first, in definition order. */
export function almanacEntries(): AlmanacEntry[] {
  const entries = (Object.keys(DEFINITIONS) as EntityKind[]).map(almanacEntry);
  return [
    ...entries.filter((e) => e.group === "Troops"),
    ...entries.filter((e) => e.group === "Buildings"),
  ];
}
