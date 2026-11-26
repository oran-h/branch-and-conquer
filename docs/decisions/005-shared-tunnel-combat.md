# Shared tunnels and underground combat

Issue #217 adds a pair of attackable entrances usable by either player. Only ordinary Sentinels and Medics enter. The builder pays 20 credits per underground tile, excluding entrances. Troops move at 80% speed, fight/heal en route and automatically continue to the opposite exit.

## Construction

`content/src/tunnels.ts` defines balance and the horizontal-then-vertical cardinal route. Entrances are 2–24 steps apart; terrain and buildings above do not divert it. With Phase 1 territory (#365), the first follows territory connected to headquarters, replacing the eight-tile headquarters radius. Both follow surface ground, clearance and occupancy rules; their combined footprints must preserve surface connectivity. The second retains its remote-site exception and need not be on connected territory. Both must be explored.

`build-tunnel` reserves/rechecks the entire quote and both sites, then creates both entrances atomically. Construction takes 40 ticks (two seconds) per underground block, excluding both entrance tiles, and shares the ordinary 400-tick building cooldown. The quote previews the price and duration together. There is at most one connection per builder. Entrances are buildings but excluded from `ConstructibleKind`: they cannot be bought separately. Their definition has zero individual price; the connection records the actual amount paid and total `buildTicks`. Canceling either unfinished entrance removes both and refunds the unbuilt share exactly once using that stored duration. Completed entrances cannot be sold or repaired.

Both entrances are protected from enemy weapons and airstrikes until both construction timers reach zero. `tunnels/protection.ts` supplies the pair-wide rule to explicit command validation/application, runtime targeting and airstrike impact. Automatic acquisition and opponent threat selection skip protected candidates before choosing a target, so a closer unfinished entrance cannot mask a legal enemy. Ordinary unfinished buildings retain their existing vulnerability. Friendly airstrike damage remains unchanged. The construction countdown, percentage and blue protection ring use the connection's actual duration; the completed pair becomes attackable on its completion tick.

`enter-tunnel` names a player's own eligible units and either player's completed entrance. Units approach on the surface first. Entry changes neither ownership nor credits. Ordinary move commands retain ordinary surface navigation.

## State and combat

`GameState.tunnels` stores connection/entrance IDs, route, paid cost, total build ticks and collapse state. IDs share `nextId`. Travelling entities have optional `tunnel` state: connection ID, original entrance and integer progress from route[0]. They stay in `entities` and count toward population. There are no authoritative renderer objects or wall-clock timers.

The tunnel system replaces the ordinary unit update while approaching/inside. Stable entity ordering, cooldowns, shield-first damage and Medic healing remain. Underground shots use the same `shotDamage` calculation as surface combat, including completed weapon research and weapon/armor classes; entrances have Structure armor and no weapon. Combat/healing distance is progress along the route, preventing shortcuts across bends. Single-file movement prevents passing through others. Opponents engage in normal weapon range. Occupied entrances/exits wait; arrivals automatically obtain legal unoccupied adjacent exit tiles and become idle. Surface orders, including ones queued before entry, cannot replace underground travel.

Each connection is a separate combat space. `sameBattlefield` guards surface acquisition/explicit attacks; `battleDistance` guards healing. Ground collision, production exits, formation reservations, building sites, mines and airstrike footprints exclude underground units. `tunnelId` on events separates underground effects from surface gunfire/healing. New abilities, targeting layers and fog consumers must preserve these boundaries.

Maintenance runs before/after unit updates. Losing either entrance disables both. Survivors return beside their original entrance, waiting for legal space if necessary. A collapsed connection remains serialized until no survivor refers to it; units are never silently deleted.

## Presentation and opponent

Two placement clicks preview route and exact quote. Shared arrows and a neutral dashed route distinguish access from builder color; selecting an entrance highlights both ends. Right-click with eligible troops to enter; use attack mode to attack an enemy entrance. Underground troops appear as colored route markers with health bars and Medic crosses. The sidebar reports shared access, combat, occupants and movement-only ETA; fights and blocked exits delay arrival.

Selected underground entities retain their selection and route markers but do not draw surface weapon-range rings. Mixed selections keep the surface units' individual rings, and a traveller's ordinary ring returns after exiting. This composes #193 without presenting a surface circle as underground reach; its existing interpolation, overlay hiding and Artillery mixed-selection rules remain unchanged.

The opponent may use either player's connection when its approach, slowed transit and onward walk improve an assault route by at least one tile of equivalent walking distance. It uses the same validated entry command. It does not build tunnels in this version.

## Composition with the current battlefield

Both entrances must be on explored ground. The first uses connected territory, without a vantage-point exemption; the second is exempt only from that territory requirement. Like a remote Port, a quote cannot disclose an enemy's hidden mine or unseen unit. Discovering either entrance reveals the shared pair and its route, including the paired exit, to that player. Entrance vision is four tiles for its owner. A completed entrance pushes territory like other completed buildings; an unfinished entrance does not. Enemy underground troops are visible only within a friendly traveller's vision along the same connection; surface exploration does not reveal them. The tunnel panel reads the same observation as the battlefield and opponent.

Underground troops neither explore nor spot surface targets, capture surface territory, supply crates or vantage points, intercept strike drones, nor take surface splash damage. Surface aircraft and ships do not block their ground exits, and exits obey the surface elevation boundary. Enemy grenades and strike drones respect unfinished entrance protection just like weapons and airstrikes. Ordinary surface rules, including aircraft targeting, patrols, terrain movement, Port production and both opponent difficulties, remain in effect. The Normal and Hard opponents can use advantageous known tunnels during their existing assault plans without replacing those plans or interrupting troops already travelling underground.

The headless rule fixtures use an explicitly flat Copper Spring map so map artwork changes do not redefine their boundaries. A separate integration regression and the native browser scenarios use the current 72×48 Verdant Divide, with both viewport sizes covering protected construction, transit, mixed selection, automatic exit and controlled encounters. The added browser cases use the instructor-authorized doubled finite ceilings; assertions and deterministic tick workloads are retained.

## Base Blast and crowded destinations

Base Blast (#219/#306) keeps its four-second charge, 6.5-tile radius, 200 damage, headquarters health payment, once-per-match history and existing system order. It damages friendly and enemy surface and airborne units, while underground travellers are in a separate space. Entrances are buildings and remain exempt, both during construction and after completion. The warning, button description and Field manual say that the blast hits units above ground.

Unit movement and tunnel maintenance resolve before Base Blast, as on current main. A unit that enters on the detonation tick is underground and spared. One that exits into the zone that tick is hit; one whose exit remains blocked is spared until it surfaces. Collapse recovery returning a survivor to the surface before detonation makes it a normal target. These boundaries use the authoritative state on that tick, with no grace period or browser timer. Mid-charge snapshots continue both systems together; legacy snapshots independently gain empty tunnel and blast lists.

At both opponent difficulties, the current Base Blast reaction delay, retreat, regrouping and siege trigger remain. Underground troops receive no surface retreat/regroup commands and do not count as besiegers for spending a blast. Surface troops approaching an entrance remain eligible for ordinary emergency orders. The crowded-destination repair (#183/#229) retains its movement/attack-move-only settling rule and shared collision checks. Tunnel approach uses an area goal and must reach an entrance rather than treating a crowd as arrival; underground occupants remain absent from surface blockers.

## Alpine transport and compact HUD

The Alpine Spring cable car and tunnels remain separate transport systems. Only surface infantry can board the cabin; an underground Sentinel or Medic cannot receive a boarding order, including a previously accepted command executing after entry. The shared `canRideCableCar` predicate also excludes underground passengers during execution and snapshot restoration. Cabin passengers remain outside `entities` as on main; underground travellers remain inside it. Each system retains its own population accounting, observations, route and arrival rules. Simultaneous journeys continue identically after a snapshot. Tunnel maintenance and cable car resolution both precede Base Blast, retaining each system's existing ordering relative to surface effects.

The compact HUD from #121 retains its objective, army control and selection overview. The tunnel panel remains above that overview inside the scrollable selection panel. Main's production smoke tests retain their functional state-boundary assertions and explicit separate performance diagnostics.

## Compatibility and validation

Same-engine snapshots retain routes, build duration, progress, cooldowns, pending commands and collapse recovery. Legacy version-1 snapshots without tunnels gain an empty list. Older tunnel snapshots without `buildTicks` retain their original 200-tick duration so partial refunds and progress stay correct. Trusted restore checks tunnel structure/references and construction totals; it is not an untrusted-upload API. These changed rules/content do not promise cross-build replay hashes or outcomes.

Scenarios cover costs/reservations, stale sites, both owners, eligibility, transit, combat/healing isolation, real mine/airstrike controls, blocked exits, collapse, snapshots and legal opponent use. Browser evidence separates ordinary construction/travel from explicitly seeded opposing squads. Balance remains provisional. Connections may cross without joining. Junctions, route editing, automatic surface pathfinding through tunnels and manual underground steering are outside this scope.
