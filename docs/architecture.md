# Architecture

Use this map of the codebase to plan changes and identify the systems your PR needs to integrate with.

## Responsibilities and imports

| Package       | Owns                                                                          | Imports                           |
| ------------- | ----------------------------------------------------------------------------- | --------------------------------- |
| `shared`      | Serializable state, entity, command, and behavior types                       | No workspace packages             |
| `content`     | Unit definitions, balance constants, map layout, and content validation       | `shared`                          |
| `simulation`  | Commands, pathfinding, harvesting, production, combat, and outcomes           | `shared`, `content`               |
| `computer-ai` | Opponent decisions using legal player commands                                | `shared`, `content`, `simulation` |
| `testing`     | Headless scenarios and benchmark workloads                                    | Game packages; no browser         |
| `apps/web`    | Phaser rendering, browser input, camera, selection, sound, and HTML interface | Game packages                     |

The simulation does not call the renderer or opponent strategy. The browser and headless runner request opponent commands, submit them, and advance the simulation explicitly.

Each package separates its responsibilities into focused modules. Simulation commands, systems, initialization, and serialization have their own files. Browser lifecycle, input, camera, renderers, UI panels, artwork, and styles have separate directories. Unit definitions and map layouts are also separate files. See [working together](collaboration.md) for the source map and how to coordinate parallel changes.

## Simulation boundary

| Function                                 | Contract                                                               |
| ---------------------------------------- | ---------------------------------------------------------------------- |
| `createGame(seed)`                       | Creates a fresh match state.                                           |
| `submitCommand(state, input)`            | Validates and queues a command; returns success or a rejection reason. |
| `step(state)`                            | Mutates the authoritative state by one tick while the match is active. |
| `serialize(state)` / `restore(snapshot)` | Round-trip trusted engine-generated state.                             |
| `hashState(state)`                       | Produces a state hash for deterministic scenario comparison.           |

Commands identify the player and execution tick. Movement and combat orders identify the selected entities and destination or target; a `sell` order lists the selected entities to sell. The simulation validates ownership, costs, capacity, and command shape. Same-tick production requests reserve pending costs so repeated input cannot overspend.

Snapshots include paths, queues, cooldowns, and pending commands. Replay compatibility is defined for the same engine and content version. `restore` is an internal trusted-snapshot boundary, not a validated file-upload API.

## Tick and state model

A tick is 50 ms: the simulation runs at 20 ticks per second. Updates apply queued commands in submission order, process production, update mobile entities in stable entity order, remove destroyed entities, and check the outcome. A unit killed earlier in a tick does not fire later in that tick.

Positions use 1,000 integer units per tile. Rendering interpolates simulation positions; animation timing, camera state, sound, and selection do not affect authoritative outcomes. A fixed map provides reproducible starting conditions. The seed also controls terrain artwork; the current gameplay rules do not need random outcomes.

Keep authoritative state as serializable data. Interfaces, composition, and focused inheritance can organize behavior without putting renderer objects or unsaved class state into the match.

## Current gameplay

Both sides begin with a headquarters, one harvester, three Sentinels, and 360 credits. Harvesters collect crystals, carry up to 100, and return them automatically. Headquarters accepts deliveries and produces units. Its queue holds five units, and each side can have 60 mobile units. Production tries the enemy-facing edges two to four tiles from headquarters first. If all are blocked, it checks the other edges from the nearest ring outward. Newly produced combat units gather near their headquarters flag in compact 3-by-3 groups with passages between groups. Automatic slots leave the front production exits clear, skip terrain and buildings, and reserve friendly destinations as well as all living mobile units' positions. After reaching a slot, a recruit becomes idle: it fires only at enemies within weapon range, rather than continuing the wider acquisition and pursuit of attack-move. Players can issue new orders immediately. A completed unit waits in the queue until a tile clears if terrain, buildings or units block every exit. Each queue entry has a stable identifier. Canceling a selected entry refunds its unbuilt fraction and preserves the order of the remaining entries. If the entry is gone when the command executes, no other entry is canceled. Older cancellation commands without an identifier still cancel the last entry.

Medics use the same combat behavior with a weak weapon; each shot, and each treatment while they have nothing to shoot, releases a heal pulse (`systems/healing.ts`, profile in `content/src/healing.ts`) that restores health to the most wounded friendly units around the Medic, up to a target limit. A healed unit is locked out of further pulses briefly (`nextHealTick`), so several Medics do not stack. A Medic heals itself only when another wounded friendly unit is in range. Treatment also runs while a Medic follows a move order: ordinary movement suppresses automatic shooting, not healing. Other kinds can become healers by adding a `HEALERS` entry.

Sentinels and Tanks engage nearby enemies while holding position, pursue an explicit attack target, and engage enemies during attack move. Ordinary movement suppresses automatic combat. A Tank costs over three times as much as a Sentinel (300 against 90), takes three times as long to build, is slower, and fires a much heavier shot less often. Harvesters have no weapon. Turrets and Sniper Towers are placed near the headquarters, become active after construction, and fire at the nearest enemy in range without moving. Both use the `defense` behavior and differ only in content values (range, damage, reload) and presentation. Both players place buildings with the same `build` command; the computer's defensive building strategy is tracked in #58.

Artillery is a mobile combat unit that costs 2,500 credits. Its 32-tile range covers the distance between the two headquarters on Verdant Divide. It uses ordinary attack orders and deals 100 damage to one target per shot, with an eight-second reload. The shell trail and blast show the shot; damage resolves on the firing tick.

A Robot Dog costs 200 credits, trains in half a Sentinel's time and carries no weapon. The dog takes explicit disarm orders for visible enemy mines. Its four-way route avoids armed enemy mine tiles and minimizes estimated exposure to enemy units and active weapons. It considers exposure during the five-second disarm as well as along the route, and recomputes at each waypoint. Ties favor shorter paths. The simulation stores the target mine ID and scheduled completion tick. Ordinary mine triggers and damage resolve first, so a dog killed during disarm detonates a still-armed target without applying additional damage, and a mine triggered by a crossing unit retains its normal damage. Older snapshots receive IDs for existing mines on restore.

Players can sell their own units and buildings with the `sell` command for `SELL_REFUND_RATIO` of the price, scaled by remaining health and shield. The headquarters, sites under construction (which offer Cancel construction instead) and buildings being repaired cannot be sold, and everything sold must be within `BUILD_RADIUS_TILES` of the owner's headquarters. `simulation/src/commands/sell.ts` holds `sellCheck` (eligibility with a reason, shared by validation and the Sell button), `sellSummary` (the sellable part of a selection, its refund and lost Harvester cargo) and `sellEntities`. A sold Harvester's cargo is not credited, and selling is not a loss: it changes no statistics and emits no event.

Research is per player. The `research` command buys an upgrade at the player's headquarters (`simulation/src/research.ts`, definitions in `content/src/upgrades.ts`); it runs alongside production and stores only the tick at which it takes effect in `PlayerState.upgrades` (a missing key means not bought). Completion is derived from `state.tick`, so no system has to finish it. Combat reads each shot's damage through `weaponDamage` at fire time, so existing and future units of the affected kinds benefit as soon as the tick is reached; unit definitions are unchanged. `restore` fills in `{}` for snapshots made before research and rejects present data with an unknown upgrade or a tick that research started on an earlier tick could not have produced. Sentinel Weapons (+3 damage for Sentinels and Shielded Sentinels, 150 credits, 30 s) is the first upgrade; the computer opponent does not research yet.

Armor and damage types scale every shot from a unit or defense. Each definition has an `armor` class (`light`, `heavy`, `structure`) and a `weapon` class (`rifle`, `cannon`, or `null` exactly when it deals no damage); both fields are required, so a new kind must choose them, and content validation rejects missing or unknown classes and any missing or non-positive cell of `DAMAGE_PERCENT` (`content/src/damage.ts`). `shotDamage` (`simulation/src/damage.ts`) composes the shot as (base damage + research from `weaponDamage`) × the weapon/armor percentage, rounded half up once and never below 1, and passes it to `applyDamage`, so shields absorb the scaled amount. Combat and defenses use it; mines and airstrikes deal their fixed damage to every class. Rifles deal 50% to heavy armor and cannons 125%; everything else, including every structure, takes 100%. The classes live in content and add no state, so older snapshots load unchanged, but outcomes depend on the engine and content version like any balance change.

Destroying the opposing headquarters ends the match. If both headquarters are removed in the same tick, the result is a draw.

## Buildings

Buildings are entities whose definition has `category: "building"`. They occupy a square footprint of tiles, block movement, can be attacked and destroyed, and do not count toward the population limit. Airstrikes damage every building except the headquarters on any tile of its footprint (`occupiesTile`); mines only trigger on units. The headquarters is the map-placed building; players place others with the `build` command.

| Module                                     | Responsibility                                                                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content/src/buildings.ts`                 | Build radius, placement cooldown, headquarters clearance, and each building kind's footprint.                                                                                   |
| `simulation/src/buildings/occupancy.ts`    | `isBuilding`/`isUnit` and `blockedByStructure`, the single source of truth for structure-blocked tiles used by pathfinding, movement and placement.                             |
| `simulation/src/buildings/placement.ts`    | `buildReadiness` (type, cooldown, queued orders, credits) and `siteCheck` (range, terrain, clearance, structures, rally flag, crystals, units), with reasons.                   |
| `simulation/src/buildings/construction.ts` | Executing `build` and `cancel-build`: payment, cooldown, construction time, refunds, and clearing routes that cross a new footprint.                                            |
| `simulation/src/buildings/repair.ts`       | `repairCheck`, `startRepair` and `resolveRepairs`: cost proportional to damage (`repairCost`), health restored over `REPAIR_TICKS`, and a per-building `REPAIR_COOLDOWN_TICKS`. |
| `simulation/src/systems/defense.ts`        | The `defense` behavior: inactive while under construction, then fires at the nearest enemy in range without moving.                                                             |

The browser preview and the build buttons call the same `buildReadiness` and `siteCheck` functions as command validation, so they always agree with the simulation; an opponent strategy should use them too.

A construction site blocks its tiles from the moment it is placed, and routes that cross it are re-planned. Placement never walls anything off: `keepsMapConnected` rejects a site if any tile reachable on foot before the placement (apart from the site itself) would become unreachable, which keeps every route between the headquarters open and prevents trapping a pocket against rocks. Sites must also leave units, crystals, the headquarters' exit ring and the owner's current rally tile free, so new recruits always have somewhere to go. If construction blocks a pending move or attack-move destination, the unit keeps the order type and takes a reachable, unoccupied tile sharing an edge with the footprint. An order aimed at an existing structure uses the same rule before applying group spacing. Units use stable IDs and reserve distinct replacement tiles. With no available adjacent tile, the blocked order ends.

To add a building: add its kind to `EntityKind` and `BuildingKind` in `shared/src/entities.ts`, write its definition in `content/src/units/`, register it in `DEFINITIONS`, and declare its footprint in `FOOTPRINT` (TypeScript requires one). It then gets placement, construction, cancel, the cooldown, blocking and a Build button automatically. Give it an existing behavior (`defense`, `stationary`) or add one in `simulation/src/systems/units.ts`, and add its artwork to `apps/web/src/art/presentation.ts`. Features that block tiles without being entities (walls, gates, destructible routes) should extend `blockedByStructure` so pathfinding and placement pick them up.

Placement is limited to `BUILD_RADIUS_TILES` of the owner's headquarters and keeps `HEADQUARTERS_CLEARANCE_TILES` around any headquarters free for production exits. A player may place one building every `BUILD_COOLDOWN_TICKS`; construction takes the building's `buildTicks`, and the building is inactive until it completes. Both values are stored in the game state, so snapshots and replays preserve them. Damaged buildings other than the headquarters can be repaired; repair and its cooldown are also stored on the entity.

## Navigation

The 40×28 map uses deterministic breadth-first shortest paths on a uniform-cost grid. Rocks and building footprints block movement. Mobile units use circular occupancy, deterministic sidesteps, and periodic rerouting around occupied tiles. Group orders spread destinations.

This implementation has limits worth considering when proposing navigation work: it has no formation planner, routes can be inefficient in dense traffic, and an open tile in a disconnected area can remain unreachable until the order is replaced or stopped. Move and attack-move orders aimed at rock or a building footprint resolve to a nearby open tile and complete there. Establish a reproducible scenario before treating a particular interaction as a confirmed defect.

## Browser graphics support

The battlefield requires WebGL. Renderer startup acquires the context that Phaser will use and selects `Phaser.WEBGL` explicitly; there is no Canvas fallback. Null, rejected or already-lost contexts show an accessible support message with a full-page Retry before match controls, UI timers, the minimap loop or development observations are installed. The existing Phaser handling of context loss during a running match is unchanged. Headless verification uses software WebGL, while the unavailable-device scenarios deliberately disable or reject context creation. Canvas feature parity is outside the supported platform contract.

## Content and presentation

Unit definitions are the source of names, descriptions, costs, production times, categories, and behavior selection. Production buttons, availability validation, and controls use that catalog. Commands check attack/harvest capabilities instead of a particular unit name. `systems/units.ts` dispatches the existing combat, harvesting, and stationary behaviors; new mechanics can introduce new systems or change these contracts.

Artwork metadata lives in `apps/web/src/art/presentation.ts`: each entity has its drawing function, texture/display size, selection/hit radius, and UI symbol. A new entity still needs a typed kind, definition, presentation, and meaningful interaction tests. This is an ordinary TypeScript design, not a fixed plugin API.

The build emits `build-info.json` and displays its source commit in the Field manual. Diagnostic command history is bounded and belongs to the browser; it does not change simulation state or determinism.

## Evolving the systems

You can introduce new mechanics, split responsibilities, replace algorithms, and change shared interfaces. Coordinate changes with affected contributors and update consumers and regression coverage in the same PR. Document a new architectural decision under `docs/decisions/` when it changes how other contributors should build on the system.

For authoritative behavior, add headless scenarios. For presentation and input, validate the browser flow and inspect the game. See [testing](testing.md) and [contributing](../CONTRIBUTING.md).
