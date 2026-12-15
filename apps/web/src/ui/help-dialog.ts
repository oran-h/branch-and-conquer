import { TICKS_PER_SECOND, TILE } from "@bac/shared";
import {
  AIRSTRIKE_COST,
  SMOKE_SCREEN_COOLDOWN_TICKS,
  SMOKE_SCREEN_COST,
  SMOKE_SCREEN_RADIUS,
  SMOKE_SCREEN_TICKS,
  IRON_CURTAIN_COOLDOWN_TICKS,
  IRON_CURTAIN_COST,
  IRON_CURTAIN_RADIUS,
  IRON_CURTAIN_TICKS,
  AIRSTRIKE_DAMAGE,
  CAMOUFLAGE_GATHER_TICKS,
  CAMOUFLAGE_STOCK_LIMIT,
  CAMOUFLAGE_TICKS,
  CAMOUFLAGE_UNITS_PER_USE,
  BASE_BLAST_CHARGE_TICKS,
  BASE_BLAST_DAMAGE,
  BASE_BLAST_RADIUS,
  BASE_PRICE_HARVESTERS,
  CLEAR_TICKS,
  DEFINITIONS,
  GARRISON,
  REFINERY_RADIUS_TILES,
  REPAIR_DEPOT,
  REPAIR_STATIONS,
  DRONE_CENTER_DAMAGE,
  DRONE_EDGE_DAMAGE,
  DRONE_MAX_STOCK,
  DRONE_RENEW_TICKS,
  DRONE_START_STOCK,
  HARVESTER_PRICE_STEP,
  HEALING_CRATE,
  RAIN_SPEED_PERCENT,
  FOREST_SPEED_PERCENT,
  MUD_SPEED_PERCENT,
  RAIN_TICKS,
  RECON_COST,
  RECON_ENDURANCE_TICKS,
  SCAN_COST,
  SCAN_TICKS,
  STIM_PRICES,
  STIM_TICKS,
  SUPPLY_DROP,
  UPGRADES,
} from "@bac/content";
import { BUILD_LABEL, REPOSITORY_URL } from "../build-info";
import { COMBAT_STIM_SHORTCUT } from "../input/action-shortcuts";
import { bugReportUrl } from "../diagnostics";
import { BUILD_SHORTCUTS } from "../input/action-shortcuts";
import { $, escapeHtml } from "./dom";
import { droneCounterNames } from "./drone-counters";
import { crippledManualEntry, thiefManualEntry } from "./manual-rules";
import { tacticalFlagsManualEntry } from "./tactical-flags-manual";
import { countWord } from "./number-words";
import { openPausingDialog } from "./settings-dialog";
import { unitRosterHtml } from "./unit-roster";

const REFINERY = DEFINITIONS.refinery;
const TOWER = DEFINITIONS["observation-tower"];
const EXTRACTOR = DEFINITIONS["crystal-extractor"];
const SNIPER = DEFINITIONS["sniper-tower"];
const DOME = DEFINITIONS["iron-dome"];
const UAV = DEFINITIONS.uav;
const TRANSPORT = DEFINITIONS["troop-transport"];
const PORT = DEFINITIONS.port;
const GUNBOAT = DEFINITIONS.gunboat;
const JET_SKI = DEFINITIONS["jet-ski"];
const WARSHIP = DEFINITIONS.warship;
const PORT_REPAIR = REPAIR_STATIONS.port!;
const DEPOT = DEFINITIONS["repair-depot"];
const EFFICIENCY = UPGRADES["production-efficiency"];
const seconds = (ticks: number) => ticks / TICKS_PER_SECOND;
/** A readable duration such as "2 min 30 s", "3 min" or "45 s". */
const duration = (ticks: number) => {
  const total = Math.round(seconds(ticks));
  const min = Math.floor(total / 60);
  const sec = total % 60;
  return [min ? `${min} min` : "", sec || !min ? `${sec} s` : ""]
    .filter(Boolean)
    .join(" ");
};

export function helpDialog(): string {
  const droneCounters = `Surface units and defenses with drone-intercepting weapons (${escapeHtml(droneCounterNames().join(", "))}) can shoot it down when in range and ready to fire. Interception depends on weapon type, not ordinary air targeting.`;
  return `  <dialog id="help-dialog" aria-labelledby="manual-title">
    <div class="section-heading"><h2 id="manual-title">Field manual</h2><form method="dialog"><button class="icon-button" aria-label="Close field manual">×</button></form></div>
    <div class="support-actions"><a id="report-bug" href="${escapeHtml(bugReportUrl())}" target="_blank" rel="noopener noreferrer">Report a bug</a><a href="${REPOSITORY_URL}/issues/new?template=idea.yml" target="_blank" rel="noopener noreferrer">Suggest an improvement</a><button id="download-diagnostics" type="button" class="text-button">Download diagnostics</button></div><p class="build-information">Build <span id="build-version">${BUILD_LABEL}</span></p>
    <div class="manual-search">
      <label for="manual-query">Find a control</label>
      <input id="manual-query" type="text" role="searchbox" aria-controls="manual-controls" placeholder="Action or key" autocomplete="off" />
      <button id="clear-manual-query" type="button" class="text-button" disabled>Clear</button>
    </div>
    <section class="manual-results" aria-labelledby="manual-controls-title">
      <h3 id="manual-controls-title">Controls</h3>
      <p id="manual-search-status" role="status"></p>
      <dl id="manual-controls">
      <dt>Left click / drag</dt><dd>Select one / many units</dd>
      <dt>Double-click unit</dt><dd>Select all visible units of the same type</dd>
      <dt>Shift + select</dt><dd>Add or remove individual units (Shift-drag still adds units)</dd>
      <dt>Garrison a strongpoint</dt><dd>Verdant Divide has two abandoned military bunkers. Select up to ${GARRISON.capacity} Sentinels, click a strongpoint, then choose Garrison selected Sentinels. They fire from its windows and still count toward population. The ${GARRISON.health}-health shell absorbs outside hits, but collapse kills everyone inside. Select your strongpoint and Evacuate Sentinels before it falls; blocked exits keep those troops inside. Select armed troops, click an enemy strongpoint, then Attack strongpoint. Enemy occupant identities remain concealed. Ruins no longer block movement; strongpoints cannot be repaired or rebuilt.</dd>
      <dt>Dig trench</dt><dd>Select one Sentinel to dig a sandbagged trench on its tile or an open tile within 2 tiles for 60 credits (up to 8 per team). Friendly infantry can enter trenches for 35% damage reduction, while enemy units and vehicles are blocked and must route around. Select Fill trench and click an adjacent friendly trench to remove it and recover half its cost. Right click or Escape cancels targeting.</dd>
      <dt>Bulldozer + right click rock / C</dt><dd>Clear a loose rock into open ground over 3 seconds. Copper Spring cliffs are permanent.</dd>
      <dt>Pontoon Bridgelayer + Build Pontoon</dt><dd>Deploy a destructible floating bridge across up to 5 water tiles on flat banks (80 credits, max 2 active). Blocks ships while intact.</dd>
      <dt>Lakes, forests, and mud</dt><dd>Lakes block ground units and construction, though units can fire across them. Dense forest blocks ground movement. Sparse forests slow ground movement by ${100 - FOREST_SPEED_PERCENT}% and mud slows it by ${100 - MUD_SPEED_PERCENT}%. Aircraft fly over these tiles and ships use water and bridges. Buildings require open ground. Ground units can take diagonal steps and may route through slow terrain.</dd>
      <dt>Rain and weather</dt><dd>The weather follows a fixed repeating cycle, the same for both sides: clear for ${duration(CLEAR_TICKS)}, then rain for ${duration(RAIN_TICKS)}. While it rains, every ground unit moves at ${RAIN_SPEED_PERCENT}% of its speed (${100 - RAIN_SPEED_PERCENT}% slower); ships and aircraft are not affected. Rain stacks with terrain slowdowns such as mud and forest. The header badge shows the current weather and the countdown to the next change.</dd>
      <dt>High ground &amp; vantage points</dt><dd>Units and defenses on high ground gain +1 tile range and +15% damage against lower targets, while uphill fire deals 20% less damage. Securing a hilltop Vantage Point grants +1 extra tile of range on that hill and lets you build Turrets and Sniper Towers within 3 tiles of the beacon.</dd>
      <dt>Rich crystal fields</dt><dd>Violet crystal fields marked with a diamond emblem on the battlefield and minimap appear on contested mid-map or distant ground. Each rich crystal pays 50% more credits (150 credits per Harvester load, 450 per Heavy Harvester load) than standard home crystals. Value is locked in when mined — including if a destroyed Harvester drops its load as salvage — so switching fields mid-load never reprices earlier crystals.</dd>
      <dt>Harvester price</dt><dd>Your first ${countWord(BASE_PRICE_HARVESTERS)} harvest units (Harvesters and Heavy Harvesters, alive, queued or inside a Repair Depot) cost their base price; each further one costs ${HARVESTER_PRICE_STEP} credits more than the one before. Losing, selling or cancelling one lowers the price again. The production button shows the next price.</dd>
      <dt>Buildings → Build shared tunnel</dt><dd>Choose two legal entrances from the Buildings tab. The dashed route costs 20 credits per underground block, excluding entrance tiles. Construction takes 2 seconds per underground block; the preview shows the total time. Both entrances are protected from enemy weapons and airstrikes until the whole connection finishes. Either side can use it: only ordinary Sentinels and Medics may enter. Right-click an entrance with them to travel at 80% speed, fight underground, and exit automatically at the other end. Ring markers and the Shared tunnels panel show underground troops. Occupied exits wait. Use E then click to attack an enemy entrance. Cancel an unfinished entrance for the unbuilt portion of the whole tunnel; losing either entrance collapses the connection and returns survivors to their original side.</dd>
      <dt>Combat Stim (${COMBAT_STIM_SHORTCUT})</dt><dd>Select your soldiers, Tanks or Artillery and click the small ⚡ Stim button that appears above them, or press <kbd>${COMBAT_STIM_SHORTCUT}</kbd>. For ${seconds(STIM_TICKS)} seconds they fire 1.3 times as often; damage, range and speed stay the same. Each unit costs a third of its price to boost (a Sentinel ${STIM_PRICES.soldier}, a Tank ${STIM_PRICES.tank}, at most 100), paid once for the whole group; if you cannot pay for all of them, nothing is spent. Units that are already boosted are skipped, and helicopters, Gunboats and buildings cannot be boosted. Boosted units glow amber, and a badge above your selection shows the seconds left. The button hides on your next click and while you aim a battlefield order; <kbd>${COMBAT_STIM_SHORTCUT}</kbd> still works while the squad is selected.</dd>
      <dt>Place mine</dt><dd>Select one Sentinel to place a mine hidden from the enemy on its tile for 50 credits. Keep mines more than three tiles from every vantage point. Each team can have four. The first enemy unit on the tile takes 45 damage and the mine disappears.</dd>
      <dt>Headquarters → Build Turret</dt><dd>Click open ground in your territory connected to your headquarters, or near a controlled Vantage Point (red means the site is blocked). While you place a building, blue dashed rings show where your finished defenses already reach; an Iron Dome's ring is violet and dotted, because it only protects against aircraft. The turret costs 270 credits, takes 12 seconds to build and cannot fire until finished. You can place one building every 20 seconds. Select a site under construction to cancel it for a refund of the unbuilt part. Units walk around buildings.</dd>
      <dt>Sniper Tower → Target priority</dt><dd>Choose Nearest (default), Light armor, or Heavy armor in the selected tower panel. The tower only fires at visible legal targets in range; if none match the preferred armor, it fires at the nearest eligible enemy.</dd>
      <dt>Headquarters → Build Sniper Tower</dt><dd>Placed the same way. It costs ${SNIPER.cost} credits and takes ${SNIPER.buildTicks / TICKS_PER_SECOND} seconds to build. It fires one heavy shot every ${SNIPER.weapon!.cooldown / TICKS_PER_SECOND} seconds at enemies up to ${SNIPER.weapon!.range / TILE} tiles away; the ring on its platform fills until the next shot, and a group that rushes it while it reloads can destroy it.</dd>
      <dt>Headquarters → Build Refinery</dt><dd>Build on explored ground in your territory connected to your headquarters, within ${REFINERY_RADIUS_TILES} tiles of an explored deposit that still has crystals. It costs ${REFINERY.cost} credits and takes ${REFINERY.buildTicks / TICKS_PER_SECOND} seconds to finish. A completed Refinery accepts Harvester deliveries and can be sold on your territory at any distance from HQ.</dd>
      <dt>Headquarters → Build Observation Tower</dt><dd>An unarmed tower for ${TOWER.cost} credits that takes ${TOWER.buildTicks / TICKS_PER_SECOND} seconds to build in your territory. Once finished it reveals everything within ${TOWER.vision / 1000} tiles, shown by the dotted ring while you place it, so you see raids coming sooner. Ground it has revealed stays revealed like any scouted ground, even after the tower is destroyed; it does not reveal camouflaged units.</dd>
      <dt>Headquarters → Build Crystal Extractor</dt><dd>Build in your territory within ${EXTRACTOR.extractor!.rangeTiles} tiles of an explored crystal field that no other extractor mines; the placement preview rings the field it will claim. It costs ${EXTRACTOR.cost} credits and takes ${EXTRACTOR.buildTicks / TICKS_PER_SECOND} seconds. Once finished it takes ${EXTRACTOR.extractor!.amount} crystals every ${EXTRACTOR.extractor!.intervalTicks / TICKS_PER_SECOND} seconds from that field and credits them at once, until the field is empty. Harvesters can still mine the same field. Selling or losing it frees the field for a new extractor.</dd>
      <dt>Headquarters → Build Iron Dome</dt><dd>Build on your territory connected to your headquarters. It costs ${DOME.cost} credits and takes ${DOME.buildTicks / TICKS_PER_SECOND} seconds to build. It can only shoot the air, but one shot destroys an Attack Helicopter, and it shoots down the plane of an enemy strike within ${DOME.weapon!.range / TILE} tiles, so the plane releases no more missiles (any already falling still land). Enemy planes arrive from the enemy's side, so place it toward that approach: it only protects what lies behind it. It also shoots down enemy strike and recon drones in range. It reloads in ${DOME.weapon!.cooldown / TICKS_PER_SECOND} seconds, shared by all of these targets, and cannot hurt ground units.</dd>
      <dt>Headquarters → Build Repair Depot</dt><dd>Build it on your territory connected to your headquarters for ${DEPOT.cost} credits; it takes ${seconds(DEPOT.buildTicks)} seconds. Select damaged ground vehicles (Tanks, Attack Jeeps, Artillery, Flak Trucks, Harvesters, Bulldozers or an empty Troop Transport) and right click your finished Depot: they drive to it and enter one at a time, while the others wait beside it, holding position and firing at enemies in range. Inside, a vehicle is hidden and cannot be ordered or hit; it regains ${(REPAIR_DEPOT.percent * TICKS_PER_SECOND) / REPAIR_DEPOT.intervalTicks}% of its maximum health per second for free and drives out once whole. The Depot's bar shows its progress. If the Depot is destroyed, the vehicle inside is lost with it; it cannot be sold while occupied.</dd>
      <dt>Headquarters → Build Port</dt><dd>Click open ground that touches water, in your territory connected to your headquarters and on ground you have explored. It costs ${PORT.cost} credits and takes ${PORT.buildTicks / TICKS_PER_SECOND} seconds to build. The status line says how many water tiles its ships can reach: a ship cannot leave its lake or canal.</dd>
        <dt>Port → Fleet</dt><dd>Select a finished Port to train Gunboats for ${GUNBOAT.cost} credits each, ${GUNBOAT.buildTicks / TICKS_PER_SECOND} seconds. A Gunboat shoots ground units, buildings, other ships and helicopters within its range. Its cannon deals ${GUNBOAT.airDamagePercent}% of its damage to air targets; keep Gunboats together to protect them from helicopter raids. In Naval Warfare, you can also train a fast Sentinel Jet Ski (${JET_SKI.cost} credits) or a heavy, long-range Warship (${WARSHIP.cost} credits), both of which fire only at surface targets. All three sail only on water and under bridges while ground units cross over them. An order to a point on land sends the ship to the nearest water. The Jet Ski's rider is part of the unit and cannot disembark.</dd>
      <dt>Port → Ship repair</dt><dd>A finished Port repairs your damaged ships within ${PORT_REPAIR.radius / TILE} tiles for free: each regains ${(PORT_REPAIR.percent * TICKS_PER_SECOND) / PORT_REPAIR.intervalTicks}% of its maximum health per second, so a badly damaged ship is whole again in about ${Math.ceil(100 / PORT_REPAIR.percent) * seconds(PORT_REPAIR.intervalTicks)} seconds. Sail it home and keep it beside the Port. Repair continues under fire, does not stack with a Medic's healing, and repairs the opponent's ships at its own Ports in the same way.</dd>
      <dt>Naval landings and island income</dt><dd>In Naval Warfare, select up to four Sentinels and right click your Gunboat to board at a shore. Sail to an island or the enemy coast, select the boat and press Unload. Passengers cannot fight aboard; a sinking boat may lose them. Landed Sentinels secure ground through the usual territory rules. Build a Port on your explored, owned coast, including an island separated from headquarters. Select its Support tab to train Harvesters onto land. They collect the green crystal deposits and deliver to your completed local Port for credits. Both sides can compete for the central island's deposits.</dd>
      <dt>Headquarters: Build Defensive Wall</dt><dd>Place one passive segment per build order. Adjacent segments can protect an approach while leaving a way around. Walls block ground units and can be attacked and destroyed. Aircraft fly over them.</dd>
      <dt>Building → Repair</dt><dd>Select a damaged building to repair it. The price is proportional to the damage (a full repair costs half the building's price); health returns over 10 seconds while it keeps fighting, and the same building can be repaired again 30 seconds after a repair starts. Headquarters cannot be repaired.</dd>
      <dt>Tank Cannon / Siege Shells</dt><dd>Select a Tank or an Artillery to buy its damage upgrade for that unit only. The unit keeps fighting while it installs, then deals more damage per shot and shows a gold ring, a chevron badge and a faint gold tint. Bought per unit. An order for several units applies to all of them or none: if one is lost before the order is carried out, nothing is charged. The upgrade price is never refunded, whether the unit is lost or sold; selling returns only the value of the unit itself.</dd>
      <dt>Sell</dt><dd>Sell selected units and buildings on your territory for half their base price, scaled by remaining health and shield. Selling a Port also refunds the ships in its queue, as Cancel would. Crystals a Harvester carries are lost. The headquarters, tunnel entrances, underground units, sites under construction and buildings being repaired cannot be sold.</dd>
      <dt>Headquarters → UAV</dt><dd>Costs ${UAV.cost} credits and takes ${UAV.buildTicks / TICKS_PER_SECOND} seconds to build. Right click ground to send it there: it circles that area and reveals what it overflies. It never fires by itself: right click a ground target in its area and it fires one of its ${UAV.munitions!.load} munitions every ${UAV.weapon!.cooldown / TICKS_PER_SECOND} seconds until the target is destroyed or out of sight. With none left it flies home, rearms for ${UAV.munitions!.rearmTicks / TICKS_PER_SECOND} seconds at your headquarters and returns to its area; Return to rearm sends it early. Only Attack Helicopters and Iron Domes can target and fire at the UAV directly. Base Blast also damages any UAV within its radius, including your own.</dd>
      <dt>Headquarters → Troop Transport</dt><dd>Costs ${TRANSPORT.cost} credits and takes ${TRANSPORT.buildTicks / TICKS_PER_SECOND} seconds to build. It is a fast, fragile, unarmed jeep that carries up to ${TRANSPORT.transport!.capacity} Sentinels. Select Sentinels and right click your transport to send them aboard: they walk to it and board, and cannot be ordered or hit while inside. Select the transport and press Unload to put them down on free tiles around it. If it is destroyed its Sentinels come out with half their health, and any that find no free tile are lost.</dd>
      <dt>Headquarters → Smoke Screen</dt><dd>Click explored ground to spend ${SMOKE_SCREEN_COST} credits on a cloud with a radius of ${SMOKE_SCREEN_RADIUS / TILE} tiles (${(2 * SMOKE_SCREEN_RADIUS) / TILE} tiles across) for ${SMOKE_SCREEN_TICKS / TICKS_PER_SECOND} seconds. A ground unit or building inside it and one outside cannot fire directly at each other, either way, while two inside, or two outside, fight as usual. It does not stop movement or hide anything from sight, aircraft ignore it, and mines, airstrikes, storms and splash still hit inside. You can lay another ${SMOKE_SCREEN_COOLDOWN_TICKS / TICKS_PER_SECOND} seconds after the last; both sides see every cloud.</dd>
      <dt>Headquarters → Iron Curtain</dt><dd>Click explored ground to spend ${IRON_CURTAIN_COST} credits: every unit and building of yours whose centre is within ${IRON_CURTAIN_RADIUS / TILE} tiles (they turn pink while you aim) turns red and takes no damage for ${IRON_CURTAIN_TICKS / TICKS_PER_SECOND} seconds, wherever it goes. Protected units keep their orders and still move and fight; units arriving later are not covered. Nothing can crush or set them alight, mines under them go off harmlessly (pins and freezes still hold), and a protected building cannot be captured or robbed: an Engineer, a Thief or the border waits until the curtain ends. Boarding a transport, strongpoint or cable car, driving into a Repair Depot, or going underground through a tunnel ends it for that unit. You can cast another ${IRON_CURTAIN_COOLDOWN_TICKS / TICKS_PER_SECOND / 60} minutes after the last; both sides see every curtain.</dd>
      <dt>Headquarters → Airstrike</dt><dd>Click the center of a row of three tiles to spend ${AIRSTRIKE_COST} credits. A plane flies across the map and drops missiles in sequence. Each hit deals ${AIRSTRIKE_DAMAGE} damage to friendly and enemy units and buildings on that tile (headquarters are not damaged; Attack Helicopters fly clear of the missiles). Right click or Escape cancels targeting.</dd>
      <dt>Headquarters → Map scan</dt><dd>Spend ${SCAN_COST} credits to reveal the whole battlefield, including enemy units, for ${seconds(SCAN_TICKS)} seconds. The fog returns exactly as it was: scanning never reveals ground permanently, and it does not reveal mines, enemy credits or research. Your weapons still need their own sight, so Artillery cannot fire at a target the scan alone reveals.</dd>
      <dt>Headquarters → Base Blast</dt><dd>Once per match, for a base under siege: click twice to confirm. A red zone of ${BASE_BLAST_RADIUS / TILE} tiles around your headquarters charges for ${BASE_BLAST_CHARGE_TICKS / TICKS_PER_SECOND} seconds, then every unit above ground in it, yours too, takes ${BASE_BLAST_DAMAGE} damage. Attack Helicopters are hit too; underground troops and buildings are not hurt. A traveller that exits into the zone before detonation is hit. The headquarters loses a quarter of its health, and the enemy can retreat while it charges. The computer fires its own when you besiege its base: pull back from its red zone.</dd>
      <dt>Headquarters → Strike drone</dt><dd>Click a tile you have explored to launch a drone from your headquarters. You start with ${DRONE_START_STOCK}, earn ${DRONE_RENEW_TICKS === 60 * TICKS_PER_SECOND ? "one a minute" : `one every ${DRONE_RENEW_TICKS / TICKS_PER_SECOND / 60} minutes`} and hold up to ${DRONE_MAX_STOCK}; they cost no credits. It flies there in a few seconds and explodes: ${DRONE_CENTER_DAMAGE} damage on the target tile and ${DRONE_EDGE_DAMAGE} on the eight around it, to friendly and enemy units and buildings alike (headquarters and Attack Helicopters are not damaged). Both sides see the target marker while it flies. ${droneCounters} Right click or Escape cancels targeting.</dd>
      <dt>Headquarters → Recon drone</dt><dd>Spend ${RECON_COST} credits, then click 2–4 waypoints and press Enter (the fourth launches at once; Backspace removes the last, right click or Escape cancels). The drone flies the route once, for up to ${RECON_ENDURANCE_TICKS / TICKS_PER_SECOND} seconds, and shows enemies near it through the fog while it flies. It explores nothing: they disappear again once it moves on. While it sees an enemy, your Artillery can fire on it. ${droneCounters} One recon drone per side flies at a time.</dd>
      <dt>Headquarters → Sentinel Weapons</dt><dd>Spend 150 credits once to research it in 30 seconds alongside production. When it finishes, your Sentinels and Shielded Sentinels deal 16 damage per shot instead of 13. Select one of your units to see its damage.</dd>
      <dt>Headquarters → Repeat production</dt><dd>Use ↻ on a unit tile to train it automatically when the queue is empty and you have enough credits and capacity. Select the active toggle again to stop repeat and finish queued units. Cancelling any queued unit also stops repeat.</dd>
      <dt>Headquarters → Fortification</dt><dd>Research for 300 credits over 30 seconds. A living headquarters gains 600 maximum and current health once, preserving missing health. For example, 1000/2400 becomes 1600/3000. The increase takes effect before combat on completion.</dd>
      <dt>Headquarters → Production Efficiency</dt><dd>Spend ${EFFICIENCY.cost} credits once on ${seconds(EFFICIENCY.researchTicks)} seconds of research alongside production. Headquarters jobs that start after completion take ${100 - EFFICIENCY.productionDurationPercent!}% less time, rounded up to a whole simulation tick. Waiting jobs benefit when they start. A job already running keeps its timing. Production tiles and queue estimates show the current effective timing. Ports use their normal production time.</dd>
      <dt>Opponent difficulty</dt><dd>Choose <b>Easy</b>, <b>Normal</b>, or <b>Hard</b> on the main menu before a skirmish or naval match. Every difficulty uses the same economy, unit, and fog-of-war rules: Easy acts on a slower cadence with a smaller army cap and simpler tactics, Normal plays balanced skirmishes, and Hard uses the full combined-arms playbook.</dd>
      <dt>Fog of war</dt><dd>Chosen on the main menu before a match, for both sides. <b>Classic</b> (the default): clouds cover the ground your units have not explored yet, and once explored, ground and every enemy on it stay in view. <b>Live sight</b>: the whole battlefield is always shown, but blurred outside the sight of your units and buildings. Enemy units show only where one of yours sees them now, and vanish again once your units leave. Enemy buildings stay faded where you last saw them, without their health, until you look again, and crystal fields show the amount you last saw.</dd>
      <dt>Supply drops</dt><dd>The first supply crate lands between the two bases, on one of two mirrored tiles that alternate from match to match (on Copper Spring, whose middle is a lake, on the northern or southern shelf), ${seconds(SUPPLY_DROP.firstLandTick)} seconds into the match, then another every ${seconds(SUPPLY_DROP.intervalTicks)} seconds somewhere in the middle of the map. Later crates come in mirrored pairs, so each side gets the nearer crate of a pair once; the sites change from match to match. The status above the minimap and a marker on the battlefield and minimap announce it ${seconds(SUPPLY_DROP.noticeTicks)} seconds before it lands. Keep combat units within ${SUPPLY_DROP.radius / TILE} tiles of the crate, with no enemy combat unit there, for ${seconds(SUPPLY_DROP.captureTicks)} seconds to gain ${SUPPLY_DROP.reward} credits; the count restarts when an enemy combat unit enters the ring or all of yours leave it. The status line and the ring show the crate's state: a solid gold ring when it is open, a dashed white ring when both sides are in it, and the holder's arc with a B or R badge, plus the seconds left, while one side holds it. Who holds a crate shows only while your units see its ground (under Classic fog, once they have explored it): otherwise it reads as open, and a computer capture as claimed. Harvesters and buildings neither capture nor block a crate. An unclaimed crate disappears after ${seconds(SUPPLY_DROP.lifetimeTicks)} seconds. The computer contests crates too.</dd>
      <dt>Healing crates</dt><dd>Every second crate, the first one ${seconds(SUPPLY_DROP.firstLandTick + SUPPLY_DROP.intervalTicks)} seconds into the match, is a healing crate: it carries a white cross, a green ring shows how far it heals, and the status line names it. Capturing it pays no credits. Instead each of your combat units within ${HEALING_CRATE.radius / TILE} tiles of the crate gains ${HEALING_CRATE.amount} health once, up to its maximum. Harvesters and buildings are not healed.</dd>
      ${thiefManualEntry()}
      ${crippledManualEntry()}
      <dt>Headquarters + R</dt><dd>Queue a Sentinel (same rules as its production button)</dd>
      <dt>Tank crushing</dt><dd>A moving Tank crushes enemy foot soldiers it touches along its path, even through a shield. Move infantry out of its path or keep them in trenches. Friendly units, Attack Dogs and units inside transports, strongpoints, tunnels or cable cars are protected. A stationary Tank does not crush; ordinary movement cannot cross blocked terrain or vehicles.</dd>
      <dt>Headquarters + T</dt><dd>Queue a Tank (same rules as its production button)</dd>
      <dt>Headquarters + C</dt><dd>Queue a Harvester (same rules as its production button)</dd>
      <dt>Production ×1 / ×5 · Shift + click / Shift + R/T/C</dt><dd>Switch the production batch selector to ×5 or hold Shift while clicking or pressing a production shortcut to queue up to 5 units at once (respecting credits, queue limit, and population)</dd>
      <dt>Headquarters + ${BUILD_SHORTCUTS.turret}</dt><dd>Start placing a Turret; press again to cancel (same rules as its Build button)</dd>
      <dt>Headquarters + ${BUILD_SHORTCUTS["sniper-tower"]}</dt><dd>Start placing a Sniper Tower; press again to cancel (same rules as its Build button)</dd>
      <dt>Headquarters + ${BUILD_SHORTCUTS.port}</dt><dd>Start placing a Port; press again to cancel (same rules as its Build button)</dd>
      <dt>Headquarters → Queue order</dt><dd>Use Move earlier or Move later to prioritize a waiting order. The active first order stays in place. When unit types are grouped, choose Show individual orders to reorder them. Port queues keep the grouped cancellation controls.</dd>
      <dt>Production queue → Cancel</dt><dd>Grouped rows combine orders of the same unit type. Cancel removes the newest order in the selected row and refunds the part of the price that is not built yet. A finished unit that is still waiting for a free exit refunds its full price, since you never received it.</dd>
      <dt>G</dt><dd>Select all combat units</dd>
      <dt>N / Shift + N</dt><dd>Switch control to the next / previous single combat unit (keeps the camera steady when on-screen; centers only if off-screen)</dd>
      <dt>Right click ground</dt><dd>Move selected units</dd>
      <dt>Right drag / L (Deploy Line)</dt><dd>Spread selected units evenly along a line with live terrain-aware preview; combines with E (attack-move) and Shift (queue). Left-click or Escape cancels mid-drag.</dd>
      <dt>J / Scatter</dt><dd>Spread the selected infantry apart, each unit at most two tiles from where it stands, away from the group. Counterplay to splash damage and Tank crushing. Entrenched infantry stays in its trench.</dd>
      <dt>Shift + right click ground</dt><dd>Queue additional movement or attack-move waypoints</dd>
      <dt>Right click enemy</dt><dd>Attack with selected combat units</dd>
      <dt>Right click a friendly Harvester</dt><dd>Escort it with selected combat units along its route</dd>
      <dt>Alpine Spring cable car</dt><dd>Select infantry and right-click an explored station on the battlefield. The cabin carries up to four across the lake. If the landing is occupied, infantry wait inside until there is room. Tanks, Harvesters and other vehicles use the ground routes.</dd>
      <dt>Right click crystals</dt><dd>Send selected harvesters to collect</dd>
      <dt>Headquarters + right click</dt><dd>Set the rally point where new combat units gather</dd>
      <dt>Infantry rally / Vehicle rally</dt><dd>With the headquarters selected, click a button, then explored ground or the minimap: new infantry, or new Tanks, Artillery and Flak Trucks, gather there instead of at the rally point. Clear sends them back to it. Aircraft keep the rally point. Escape or right click cancels</dd>
      <dt>E, then click</dt><dd>Attack move: advance and engage enemies en route</dd>
      <dt>P or Patrol, then click</dt><dd>Combat units repeat a route from their starting tile. In a group, units already on the destination hold position. Combat takes priority, so Artillery can stay put while it has a target. Stop or give a new order to end the patrol. An obstructed endpoint ends a ground unit's patrol; an Attack Helicopter patrols over anything.</dd>
      <dt>X</dt><dd>Stop selected units</dd>
      <dt>Fall back</dt><dd>Order selected ground combat units to move toward your headquarters. Each gets its own reachable destination up to eight tiles away. Units without an open destination keep their current orders. Units can still queue up in narrow passages.</dd>
      <dt>Shift + X</dt><dd>Hold position: selected combat units stay anchored and fire only at enemies within range without chasing</dd>
      <dt>V / Camouflage</dt><dd>Hide up to ${CAMOUFLAGE_UNITS_PER_USE} selected Sentinels from the enemy for ${CAMOUFLAGE_TICKS / TICKS_PER_SECOND} seconds, spending one camouflage (the leaf count on the button). A Sentinel standing idle beside a forest gathers one every ${CAMOUFLAGE_GATHER_TICKS / TICKS_PER_SECOND} seconds, up to ${CAMOUFLAGE_STOCK_LIMIT} per side. Hidden units cannot be seen or targeted, but firing, taking damage or an enemy unit within a tile reveals them, so give a move order to sneak past.</dd>
      <dt>Shift + 1–9</dt><dd>Save selection as a control group (nothing selected clears it)</dd>
      <dt>1–9</dt><dd>Select a control group</dd>
      <dt>1–9 twice quickly</dt><dd>Select a control group and centre the camera on it (B goes back); double-clicking its button in the group bar does the same</dd>
      <dt>WASD / arrows</dt><dd>Pan the camera</dd>
      <dt>Middle drag / Alt + drag / Pan mode</dt><dd>Drag the battlefield to pan the camera; on a trackpad, hold Alt (Option on a Mac) and drag, or toggle the hand button in the camera controls to drag with the left button (Esc exits). It never selects or orders anything</dd>
      <dt>Click / drag minimap</dt><dd>Move the camera across the battlefield. While Attack move (E) or Patrol (P) is armed, a click sets its destination instead</dd>
      <dt>Double-click minimap</dt><dd>Move the camera there and zoom in to a close-up (never zooms out)</dd>
      ${tacticalFlagsManualEntry()}
      <dt>Right click minimap</dt><dd>Order selected units (or set rally point) without moving the camera</dd>
      <dt>Mouse wheel / trackpad swipe</dt><dd>Scroll up or down to zoom gently around the center of the view. Scroll sideways to pan left or right.</dd>
      <dt>Trackpad pinch</dt><dd>Zoom gradually toward the mouse pointer</dd>
      <dt>H</dt><dd>Select and focus headquarters</dd>
      <dt>U</dt><dd>Centre the camera on the latest attack or loss from the last 30 seconds, as clicking its event line does (B goes back)</dd>
      <dt>B</dt><dd>Return to the view you left with H or the Headquarters button</dd>
      <dt>Camera controls above the minimap</dt><dd>Use minus and plus to zoom around the center of your view; the percentage shows the current zoom. Fit map shows the whole battlefield and keeps it fitted when you resize, until you move or zoom again. Tab between these buttons and press Enter or Space to use them, including while paused or inspecting the final battlefield.</dd>
      <dt>Space / Escape</dt><dd>Pause / clear selection</dd>
      <dt>Music and combat sounds</dt><dd><a href="https://opengameart.org/content/the-final-battle" target="_blank" rel="noopener noreferrer">The Final Battle</a> by skrjablin (CC0) loops during the match at its original source level, including its brief loop pause. Combat does not change its volume. Each armed unit has its own firing sound. Settings adjusts Music, Combat sounds, and Interface sounds separately; the header sound button mutes all three. Music keeps playing in Settings so you can preview its level.</dd>
      ${unitRosterHtml()}
      </dl>
    </section>
    <p>Your harvester collects crystals automatically and delivers them to the nearest reachable friendly headquarters or completed Refinery. Spend credits on more harvesters and troops; every unit you can train is listed above. Tanks cost more and take longer to build, but hit far harder. Rifles deal only half damage to a Tank’s heavy armor, while cannons deal extra; the Almanac lists each piece’s weapon and armor.</p>
    <p>Production is available from the command panel. The computer uses the same economy and unit rules. Destroy its headquarters to win.</p><p><strong>Survival</strong> (main menu): red has only its headquarters and no harvester. After one minute to build up, a wave arrives every minute: red is credited exactly that wave's price and produces it through the normal rules, then sends it at your headquarters. The top bar counts down to the next wave; in the last 30 seconds it also names the wave's broad approach (for example "· North-east approach") and the minimap shows a matching arrow where the waves set out. That is the direction of travel from the map layout, not a promised route. Survive all three waves to win; in Survival the red headquarters cannot be destroyed.</p><p>Attach the diagnostic JSON to a bug report when useful. It contains game state, recent orders, and browser information. Review it before sharing.</p>
  </dialog>`;
}

export function bindFieldManual(): void {
  const dialog = $<HTMLDialogElement>("help-dialog");
  const input = $<HTMLInputElement>("manual-query");
  const clear = $<HTMLButtonElement>("clear-manual-query");
  const terms = $("manual-controls").querySelectorAll<HTMLElement>("dt");

  function filterControls() {
    const query = input.value.trim().toLowerCase();
    let matches = 0;
    for (const term of terms) {
      const description = term.nextElementSibling as HTMLElement;
      const visible =
        term.textContent.toLowerCase().includes(query) ||
        description.textContent.toLowerCase().includes(query);
      term.hidden = !visible;
      description.hidden = !visible;
      if (visible) matches++;
    }
    clear.disabled = input.value.length === 0;
    $("manual-search-status").textContent = !matches
      ? "No matching controls. Try another action or key."
      : query
        ? `${matches} of ${terms.length} controls`
        : "";
  }

  function reset() {
    input.value = "";
    filterControls();
  }

  // The first Escape during IME composition belongs to the text editor.
  // Let the IME handle it, suppressing both the explicit dialog handler and
  // any native dialog cancel request generated by that same key.
  let composingEscape = false;
  input.addEventListener("keydown", (event) => {
    composingEscape = event.isComposing && event.key === "Escape";
    if (composingEscape) event.stopPropagation();
  });
  dialog.addEventListener("cancel", (event) => {
    if (composingEscape) {
      event.preventDefault();
      composingEscape = false;
    }
  });
  input.addEventListener("input", filterControls);
  clear.addEventListener("click", () => {
    reset();
    input.focus();
  });

  // Phaser captures these events on window. Keep native editing and control
  // activation in the modal, while keyup still releases held camera keys.
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  dialog.addEventListener("keyup", (event) => {
    if (event.code === "Space") event.stopPropagation();
  });

  for (const trigger of ["menu-help", "help"]) {
    $(trigger).addEventListener("click", () => {
      composingEscape = false;
      reset();
      openPausingDialog(
        "help-dialog",
        trigger === "menu-help" ? $("menu-help-toggle") : undefined,
      );
    });
  }
}
