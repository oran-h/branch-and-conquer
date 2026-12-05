<div align="center">

<a href="https://branch-and-conquer.vercel.app/">
  <img src="docs/readme/hero-banner.jpg" alt="Branch &amp; Conquer — Build. Command. Conquer." width="100%" />
</a>

<h1>Real-Time Strategy Across Land, Air, and Sea</h1>

<p>
  An open-source real-time strategy game built for the web. Master your economy, command combined-arms forces, control strategic terrain, and outmaneuver your enemies.
</p>

<p>
  <a href="https://branch-and-conquer.vercel.app/"><img src="https://img.shields.io/badge/▶_Play_Now_in_Browser-6cf536?style=for-the-badge&amp;labelColor=101815" alt="Play Now in Browser" /></a>
</p>

<p>
  <a href="#gameplay-showcase">Showcase</a>
  &nbsp;·&nbsp;
  <a href="#core-gameplay">Core Gameplay</a>
  &nbsp;·&nbsp;
  <a href="#game-modes">Game Modes</a>
  &nbsp;·&nbsp;
  <a href="#units--arsenal">Arsenal</a>
  &nbsp;·&nbsp;
  <a href="#battlefields">Battlefields</a>
  &nbsp;·&nbsp;
  <a href="#under-the-hood">Architecture</a>
  &nbsp;·&nbsp;
  <a href="#getting-started">Quick Start</a>
  &nbsp;·&nbsp;
  <a href="#contributing">Contribute</a>
</p>

<p>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&amp;labelColor=101815" alt="TypeScript" /></a>
  <a href="https://phaser.io/"><img src="https://img.shields.io/badge/Phaser-WebGL-f0cf65?style=flat-square&amp;labelColor=101815" alt="Phaser WebGL" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-8fb07a?style=flat-square&amp;labelColor=101815" alt="MIT License" /></a>
</p>

<sub>Desktop browser with WebGL, keyboard, and mouse · No account required.</sub>

</div>

<br />

## Gameplay Showcase

<a href="docs/readme/screenshots/land-combat.jpg">
  <img src="docs/readme/screenshots/land-combat.jpg" alt="Armored tanks and artillery contesting bridges and the central island on Verdant Divide" width="100%" />
</a>

<sub>Sandbox match on Verdant Divide: armored spearheads contesting river bridges, territory borders, and Shared Tunnels.</sub>

<br /><br />

https://github.com/user-attachments/assets/27234f61-0d7e-4dd0-8bbf-c5807964104c

<div align="center">
  <sub>Gameplay Trailer (1080p) · <a href="https://github.com/user-attachments/assets/27234f61-0d7e-4dd0-8bbf-c5807964104c">Direct MP4 link</a> · <a href="https://branch-and-conquer.vercel.app/">Play live in browser</a></sub>
</div>

<br />

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/readme/screenshots/base-and-economy.jpg">
        <img src="docs/readme/screenshots/base-and-economy.jpg" alt="Developed base with Refineries, Crystal Extractors, Turrets, Iron Dome, Repair Depot, and active Harvesters" width="100%" />
      </a>
      <br />
      <strong>Base &amp; Crystal Economy</strong>
      <br />
      <sub>Fortified perimeter with Refineries, Crystal Extractors, Repair Depot, Iron Dome, and Harvesters (Sandbox).</sub>
    </td>
    <td width="50%" valign="top">
      <a href="docs/readme/screenshots/naval-combat.jpg">
        <img src="docs/readme/screenshots/naval-combat.jpg" alt="Naval Warfare fleet battle on Tidal Reach with coastal Ports, Gunboats, Sentinel Jet Skis, and a Warship" width="100%" />
      </a>
      <br />
      <strong>Naval Warfare on Tidal Reach</strong>
      <br />
      <sub>Coastal Ports, Gunboats, and Warships contesting sea lanes and the resource-rich central island.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/readme/screenshots/air-and-anti-air.jpg">
        <img src="docs/readme/screenshots/air-and-anti-air.jpg" alt="Attack Helicopters, UAV, Airstrike flyover, and mobile Flak Trucks" width="100%" />
      </a>
      <br />
      <strong>Air Power &amp; Anti-Air</strong>
      <br />
      <sub>Attack Helicopters, UAVs, and Airstrike flyovers countered by mobile Flak Trucks (Sandbox).</sub>
    </td>
    <td width="50%" valign="top">
      <a href="docs/readme/screenshots/terrain-and-abilities.jpg">
        <img src="docs/readme/screenshots/terrain-and-abilities.jpg" alt="Shared Tunnels, elevated ridges, Smoke Screen, and Iron Curtain protection" width="100%" />
      </a>
      <br />
      <strong>Terrain &amp; Tactical Abilities</strong>
      <br />
      <sub>Elevated ridges, Shared Tunnels, Smoke Screen cover, and Iron Curtain shielding (Sandbox).</sub>
    </td>
  </tr>
</table>

<br />

## Core Gameplay

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/gifs/build-and-expand.gif" alt="Building a Refinery and defensive structures around Headquarters to expand territory" width="100%" />
      <h3>Build &amp; Expand</h3>
      Anchor your territory around Headquarters with layered turrets, sniper towers, anti-air defenses, and walls. Extend your reach with coastal Ports and underground Shared Tunnels beneath contested ground.
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/gifs/harvest-and-produce.gif" alt="Harvesters delivering crystals while combat units queue for production" width="100%" />
      <h3>Harvest &amp; Produce</h3>
      Balance military tempo against escalating collector costs as Harvesters mine crystal fields. Place forward Refineries and Crystal Extractors near contested deposits to sustain late-game production.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/gifs/command-and-maneuver.gif" alt="Selecting a combined-arms battlegroup and maneuvering across river bridges" width="100%" />
      <h3>Command &amp; Maneuver</h3>
      Box-select squads, bind control groups (<code>1</code>–<code>9</code>), and coordinate attack-move, patrol, or escort orders. Synchronize multi-prong pushes across choke points and sea lanes with category rally points.
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/gifs/combined-arms-combat.gif" alt="Combined-arms clash with Tanks, Artillery, Flak Trucks, Infantry, and Attack Helicopters" width="100%" />
      <h3>Combined-Arms Combat</h3>
      Pair frontline infantry with directional-armor tanks, siege artillery, mobile anti-air, aircraft, and naval fleets. Armor matchups and flanking decide every engagement—no single unit wins alone.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/gifs/tactical-abilities.gif" alt="Activating Airstrike, Smoke Screen, Iron Curtain, Strike Drone, and Base Blast" width="100%" />
      <h3>Tactical Abilities</h3>
      Swing close battles with HQ research, per-unit weapon upgrades, and timed field powers including Airstrikes, Smoke Screens, Iron Curtain shields, reconnaissance drones, and Base Blast.
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/gifs/strategic-terrain.gif" alt="Units navigating rock ridges, bridges, and elevated terrain with tactical support" width="100%" />
      <h3>Strategic Terrain</h3>
      Exploit high-ground observation overlooks, river bridges, forest flanks, cable-car passes, and weather cycles that slow ground troops. Clear obstacles with Bulldozers or bypass them by air and tunnel.
    </td>
  </tr>
</table>

<br />

## Game Modes

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/readme/screenshots/mode-skirmish.jpg">
        <img src="docs/readme/screenshots/mode-skirmish.jpg" alt="Skirmish mode live gameplay on Copper Spring" width="100%" />
      </a>
      <h3>Skirmish</h3>
      Classic base-versus-base warfare against a fair computer opponent playing by the exact same rules. Grow your economy, contest map control, and destroy the enemy Headquarters.
    </td>
    <td width="50%" valign="top">
      <a href="docs/readme/screenshots/mode-survival.jpg">
        <img src="docs/readme/screenshots/mode-survival.jpg" alt="Survival mode wave defense on Alpine Spring" width="100%" />
      </a>
      <h3>Survival</h3>
      Fortify your perimeter and hold out against three escalating enemy waves of combined infantry and heavy armor.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/readme/screenshots/mode-naval.jpg">
        <img src="docs/readme/screenshots/mode-naval.jpg" alt="Naval Warfare mode on Tidal Reach with coastal Port and ships" width="100%" />
      </a>
      <h3>Naval Warfare</h3>
      Set on <strong>Tidal Reach</strong>. Build coastal Ports, contest sea lanes with naval fleets, secure central island deposits, and execute amphibious landings.
    </td>
    <td width="50%" valign="top">
      <a href="docs/readme/screenshots/mode-sandbox.jpg">
        <img src="docs/readme/screenshots/mode-sandbox.jpg" alt="Sandbox mode with configurable opponent, unlimited credits, and map reveal" width="100%" />
      </a>
      <h3>Sandbox</h3>
      Experiment freely with unlimited credits, optional map reveal, and configurable opponent intensity (<code>Off</code>, <code>Passive</code>, <code>Normal</code>, <code>Hard</code>) without affecting match records.
    </td>
  </tr>
</table>

<br />

## Units &amp; Arsenal

Every unit and structure brings a distinct tactical role and counterplay profile, baked from the project's 3D Render Studio pipeline (`apps/web/src/art/units3d/`).

<h3>Infantry</h3>
<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/soldier.png" width="96" height="96" alt="Sentinel portrait" /><br />
      <strong>Sentinel</strong><br />
      <sub>Frontline rifleman · mines &amp; tunnel transit</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/shielded-sentinel.png" width="96" height="96" alt="Shielded Sentinel portrait" /><br />
      <strong>Shielded Sentinel</strong><br />
      <sub>Energy-shielded vanguard absorbing opening fire</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/rpg-soldier.png" width="96" height="96" alt="RPG Soldier portrait" /><br />
      <strong>RPG Soldier</strong><br />
      <sub>Dedicated anti-armor &amp; anti-structure rockets</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/grenadier.png" width="96" height="96" alt="Grenadier portrait" /><br />
      <strong>Grenadier</strong><br />
      <sub>Splash-damage area denial vs. clusters</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/machine-gunner.png" width="96" height="96" alt="Machine Gunner portrait" /><br />
      <strong>Machine Gunner</strong><br />
      <sub>Braced heavy suppression line fire</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/cryo-trooper.png" width="96" height="96" alt="Cryo Trooper portrait" /><br />
      <strong>Cryo Trooper</strong><br />
      <sub>Stasis freeze shot halting enemy movement</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/flame-trooper.png" width="96" height="96" alt="Flame Trooper portrait" /><br />
      <strong>Flame Trooper</strong><br />
      <sub>Close-range incendiary cone &amp; burn damage</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/attack-dog.png" width="96" height="96" alt="Attack Dog portrait" /><br />
      <strong>Attack Dog</strong><br />
      <sub>Fast pursuit unit pinning enemy infantry</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/thief.png" width="96" height="96" alt="Thief portrait" /><br />
      <strong>Thief</strong><br />
      <sub>Covert raider siphoning enemy Refineries</sub>
    </td>
  </tr>
</table>

<h3>Armored &amp; Engineering Vehicles</h3>
<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/tank.png" width="96" height="96" alt="Tank portrait" /><br />
      <strong>Tank</strong><br />
      <sub>Directional-armor spearhead · crushes infantry</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/artillery.png" width="96" height="96" alt="Artillery portrait" /><br />
      <strong>Artillery</strong><br />
      <sub>Long-range indirect siege bombardment</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/flak-truck.png" width="96" height="96" alt="Flak Truck portrait" /><br />
      <strong>Flak Truck</strong><br />
      <sub>Mobile anti-air escort vs. flyers &amp; drones</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/troop-transport.png" width="96" height="96" alt="Troop Transport portrait" /><br />
      <strong>Troop Transport</strong><br />
      <sub>Fast unarmed carrier for infantry squads</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/attack-jeep.png" width="96" height="96" alt="Attack Jeep portrait" /><br />
      <strong>Attack Jeep</strong><br />
      <sub>Light rapid-response reconnaissance guntruck</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/bulldozer.png" width="96" height="96" alt="Bulldozer portrait" /><br />
      <strong>Bulldozer</strong><br />
      <sub>Clears rock obstacles &amp; enemy trenches</sub>
    </td>
  </tr>
</table>
<sub>Also deployable from Vehicles: <strong>Pontoon Bridgelayer</strong> for temporary water crossings.</sub>

<h3>Air, Naval &amp; Support Forces</h3>
<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/aircraft.png" width="96" height="96" alt="Attack Helicopter portrait" /><br />
      <strong>Attack Helicopter</strong><br />
      <sub>Aircraft · terrain-ignoring rocket gunship</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/uav.png" width="96" height="96" alt="UAV portrait" /><br />
      <strong>UAV</strong><br />
      <sub>Aircraft · high-altitude recon &amp; precision strikes</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/anti-tank-drone.png" width="96" height="96" alt="Anti-Tank Drone portrait" /><br />
      <strong>Anti-Tank Drone</strong><br />
      <sub>Aircraft · single-use airborne strike drone</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/gunboat.png" width="96" height="96" alt="Gunboat portrait" /><br />
      <strong>Gunboat</strong><br />
      <sub>Naval · sea-lane combat &amp; amphibious landings</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/warship.png" width="96" height="96" alt="Warship portrait" /><br />
      <strong>Warship</strong><br />
      <sub>Naval · heavy coastal bombardment vessel</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/jet-ski.png" width="96" height="96" alt="Sentinel Jet Ski portrait" /><br />
      <strong>Sentinel Jet Ski</strong><br />
      <sub>Naval · fast coastal scout &amp; raider</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/medic.png" width="96" height="96" alt="Medic portrait" /><br />
      <strong>Medic</strong><br />
      <sub>Support · continuous triage &amp; tunnel transit</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/engineer.png" width="96" height="96" alt="Engineer portrait" /><br />
      <strong>Engineer</strong><br />
      <sub>Support · captures weakened enemy structures</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/scout.png" width="96" height="96" alt="Scout portrait" /><br />
      <strong>Scout</strong><br />
      <sub>Support · wide-vision field reconnaissance</sub>
    </td>
  </tr>
</table>

<h3>Defensive Structures</h3>
<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/turret.png" width="96" height="96" alt="Turret portrait" /><br />
      <strong>Turret</strong><br />
      <sub>All-around perimeter gun vs. ground &amp; air</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/sniper-tower.png" width="96" height="96" alt="Sniper Tower portrait" /><br />
      <strong>Sniper Tower</strong><br />
      <sub>Long-range tower with armor priority</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/iron-dome.png" width="96" height="96" alt="Iron Dome portrait" /><br />
      <strong>Iron Dome</strong><br />
      <sub>Anti-air battery vs. flyers, drones &amp; airstrikes</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/wall.png" width="96" height="96" alt="Defensive Wall portrait" /><br />
      <strong>Defensive Wall</strong><br />
      <sub>Destructible barrier shaping ground paths</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/tunnel-entrance.png" width="96" height="96" alt="Tunnel Entrance portrait" /><br />
      <strong>Tunnel Entrance</strong><br />
      <sub>Shared underground transit for foot troops</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/observation-tower.png" width="96" height="96" alt="Observation Tower portrait" /><br />
      <strong>Observation Tower</strong><br />
      <sub>Wide-radius early-warning radar outpost</sub>
    </td>
  </tr>
  <tr>
    <td colspan="3" align="center" valign="top">
      <img src="docs/readme/units/storm-beacon.png" width="96" height="96" alt="Storm Beacon portrait" /><br />
      <strong>Storm Beacon</strong><br />
      <sub>Strategic superstructure charging a map-wide lightning strike</sub>
    </td>
  </tr>
</table>

<h3>Economy &amp; Infrastructure</h3>
<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/headquarters.png" width="96" height="96" alt="Headquarters portrait" /><br />
      <strong>Headquarters</strong><br />
      <sub>Command center, production, research &amp; abilities</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/refinery.png" width="96" height="96" alt="Refinery portrait" /><br />
      <strong>Refinery</strong><br />
      <sub>Forward crystal drop-off shortening harvest trips</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/crystal-extractor.png" width="96" height="96" alt="Crystal Extractor portrait" /><br />
      <strong>Crystal Extractor</strong><br />
      <sub>Automated direct crystal mining beside deposits</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/port.png" width="96" height="96" alt="Port portrait" /><br />
      <strong>Port</strong><br />
      <sub>Coastal shipyard, fleet repair &amp; island base</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/harvester.png" width="96" height="96" alt="Harvester portrait" /><br />
      <strong>Harvester</strong><br />
      <sub>Automated crystal collector powering economy</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/heavy-harvester.png" width="96" height="96" alt="Harvester 3000 Pro Max portrait" /><br />
      <strong>Harvester 3000 Pro Max</strong><br />
      <sub>Armored long-range crystal collector</sub>
    </td>
  </tr>
</table>
<sub>Also constructible: <strong>Repair Depot</strong> for repairing damaged ground vehicles. Full stats and counters live in the in-game <strong>Almanac</strong> and <a href="docs/gameplay.md">Gameplay Guide</a>.</sub>

<br />

## Battlefields

Every theater demands a different opening—from multi-bridge river control and narrow alpine choke points to island naval logistics.

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="apps/web/src/assets/map-previews/verdant-divide.jpg">
        <img src="apps/web/src/assets/map-previews/verdant-divide.jpg" alt="Verdant Divide battlefield map preview" width="100%" />
      </a>
      <br />
      <strong>Verdant Divide</strong> <code>72 × 48</code>
      <br />
      <sub>Macro theater split by a winding river, fortified central island, bridges, forest flanks, and high-ground overlooks.</sub>
    </td>
    <td width="50%" valign="top">
      <a href="apps/web/src/assets/map-previews/alpine-spring.jpg">
        <img src="apps/web/src/assets/map-previews/alpine-spring.jpg" alt="Alpine Spring battlefield map preview" width="100%" />
      </a>
      <br />
      <strong>Alpine Spring</strong> <code>40 × 28</code>
      <br />
      <sub>Symmetric mountain valley framing a central lake, tight cliff chokepoints, and twin cable-car infantry crossings.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="apps/web/src/assets/map-previews/copper-spring.jpg">
        <img src="apps/web/src/assets/map-previews/copper-spring.jpg" alt="Copper Spring battlefield map preview" width="100%" />
      </a>
      <br />
      <strong>Copper Spring</strong> <code>40 × 28</code>
      <br />
      <sub>Fast-paced desert mesas with open flanking shoulders, rock rims, and contested central rich crystal fields.</sub>
    </td>
    <td width="50%" valign="top">
      <a href="apps/web/src/assets/map-previews/tidal-reach.jpg">
        <img src="apps/web/src/assets/map-previews/tidal-reach.jpg" alt="Tidal Reach naval battlefield map preview" width="100%" />
      </a>
      <br />
      <strong>Tidal Reach</strong> <code>72 × 48</code>
      <br />
      <sub>Archipelago theater built for Naval Warfare, connecting two home islands around a resource-bearing central island.</sub>
    </td>
  </tr>
</table>

> **Procedural Battlefields (`72 × 48`):** Beyond the four handcrafted maps, a deterministic seeded generator builds balanced rivers, bridges, forests, ridges, and crystal fields from any seed.

<br />

## Under the Hood

Branch &amp; Conquer enforces a strict package boundary between rules and presentation. The entire game runs inside a **fixed-tick deterministic simulation** (`packages/simulation`) with zero Phaser or browser API dependencies—giving you verifiable `.bacreplay` matches, a fair AI opponent that issues the exact same commands as a human player, and fast headless testing without launching a browser.

<img src="docs/readme/architecture-dark.svg" alt="Branch &amp; Conquer System Architecture showing Runtime Application (apps/web, packages/computer-ai, packages/simulation, packages/content, packages/shared) and Offline Development &amp; Verification (packages/testing, tools/render-studio &amp; sprite-baker, tests/browser)" width="100%" />

<br />

- **Runtime Core (`apps/web`, `packages/computer-ai`, `packages/simulation`)** — Phaser + WebGL handles rendering, camera, HUD, Web Audio, and autosaves, while `packages/simulation` and `packages/computer-ai` run pure deterministic state transitions over shared `packages/content` and `packages/shared` contracts.
- **Offline Verification &amp; Asset Pipeline (`packages/testing`, `tools/`, `tests/browser/`)** — Vitest suites, Combat Lab balance trials (`pnpm lab`), benchmarks, Playwright E2E checks, and the Three.js PBR pipeline (`tools/render-studio`, `tools/sprite-baker`) run strictly offline and are never bundled into the browser client.

Deep dives: [Architecture](docs/architecture.md) · [Testing &amp; Benchmarks](docs/testing.md) · [PBR Asset Pipeline](docs/pbr-integration.md) · [UI Design System](docs/ui-design-system.md)

<br />

## Getting Started

**Prerequisites:** [Node.js 24](.nvmrc) (`24.14.0`, `>=24 <25`) and `pnpm 11.25.0`. No API keys, cloud accounts, or external databases are required.

```bash
git clone https://github.com/oran-h/branch-and-conquer.git
cd branch-and-conquer
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed by Vite (default `http://localhost:5173`).

| Command                              | Purpose                                                                      |
| :----------------------------------- | :--------------------------------------------------------------------------- |
| `pnpm dev`                           | Start the local Vite development server                                      |
| `pnpm check`                         | Run full verification (`typecheck`, `lint`, `format:check`, `test`, `build`) |
| `pnpm test`                          | Run headless Vitest simulation and unit tests                                |
| `pnpm test:browser`                  | Run Playwright browser smoke &amp; UI checks                                 |
| `pnpm lab tank,tank soldier,soldier` | Run unit-vs-unit balance experiments in Combat Lab                           |
| `pnpm benchmark`                     | Run simulation performance benchmarks                                        |

See [docs/getting-started.md](docs/getting-started.md) for troubleshooting and Playwright setup.

<br />

## Contributing

Contributions are welcome across **engineering**, **map design**, **game balance**, **UI/UX**, **accessibility**, **audio**, **3D art**, **testing**, and **documentation**.

1. Read [CONTRIBUTING.md](CONTRIBUTING.md) and review [GOVERNANCE.md](GOVERNANCE.md) for ownership, review flow, and maintainer model.
2. Pick an open idea in [docs/backlog.md](docs/backlog.md) or open a proposal on [GitHub Issues](https://github.com/oran-h/branch-and-conquer/issues).
3. Consult [docs/collaboration.md](docs/collaboration.md) and [docs/decisions/](docs/decisions) before changing shared simulation or UI contracts.

<br />

## Documentation &amp; License

- **Guides:** [Gameplay](docs/gameplay.md) · [Architecture](docs/architecture.md) · [Getting Started](docs/getting-started.md) · [Testing](docs/testing.md) · [PBR Pipeline](docs/pbr-integration.md) · [UI Design System](docs/ui-design-system.md)
- **Credits &amp; Licenses:** Original code and artwork are licensed under the [MIT License](LICENSE). Founding origins and contributor attribution live in [CREDITS.md](CREDITS.md), and third-party asset provenance in [ASSETS.md](ASSETS.md).
- **Community &amp; Security:** [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [GOVERNANCE.md](GOVERNANCE.md) · [SECURITY.md](SECURITY.md)

<br />

<div align="center">
  <strong>BUILD. COMMAND. CONQUER.</strong><br />
  <a href="https://branch-and-conquer.vercel.app/">▶ Launch Branch &amp; Conquer</a>
</div>
