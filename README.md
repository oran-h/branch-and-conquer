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

Every unit and structure in Branch &amp; Conquer has a distinct battlefield role and counterplay profile, rendered from the project's 3D Render Studio asset pipeline (`apps/web/src/art/units3d/`).

<h3>Infantry</h3>
<table>
  <tr>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/soldier.png" width="76" height="76" alt="Sentinel portrait" /><br />
      <strong>Sentinel</strong><br />
      <sub>Core frontline rifleman · mines &amp; tunnel transit</sub>
    </td>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/shielded-sentinel.png" width="76" height="76" alt="Shielded Sentinel portrait" /><br />
      <strong>Shielded Sentinel</strong><br />
      <sub>100-point shield · absorbs opening volleys</sub>
    </td>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/rpg-soldier.png" width="76" height="76" alt="RPG Soldier portrait" /><br />
      <strong>RPG Soldier</strong><br />
      <sub>Anti-armor &amp; anti-structure rocket specialist</sub>
    </td>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/grenadier.png" width="76" height="76" alt="Grenadier portrait" /><br />
      <strong>Grenadier</strong><br />
      <sub>Splash-damage area denial vs infantry</sub>
    </td>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/machine-gunner.png" width="76" height="76" alt="Machine Gunner portrait" /><br />
      <strong>Machine Gunner</strong><br />
      <sub>Braced heavy suppression line fire</sub>
    </td>
  </tr>
</table>
<sub>Additional specialists in the Infantry tab: <strong>Cryo Trooper</strong>, <strong>Flame Trooper</strong>, <strong>Attack Dog</strong>, and <strong>Thief</strong>.</sub>

<h3>Armored Vehicles</h3>
<table>
  <tr>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/tank.png" width="76" height="76" alt="Tank portrait" /><br />
      <strong>Tank</strong><br />
      <sub>Directional armor · crushes foot infantry</sub>
    </td>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/artillery.png" width="76" height="76" alt="Artillery portrait" /><br />
      <strong>Artillery</strong><br />
      <sub>Long-range indirect siege bombardment</sub>
    </td>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/flak-truck.png" width="76" height="76" alt="Flak Truck portrait" /><br />
      <strong>Flak Truck</strong><br />
      <sub>Mobile anti-air escort vs flyers &amp; drones</sub>
    </td>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/troop-transport.png" width="76" height="76" alt="Troop Transport portrait" /><br />
      <strong>Troop Transport</strong><br />
      <sub>Fast unarmed carrier for 4 Sentinels</sub>
    </td>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/bulldozer.png" width="76" height="76" alt="Bulldozer portrait" /><br />
      <strong>Bulldozer</strong><br />
      <sub>Clears rock obstacles &amp; enemy trenches</sub>
    </td>
  </tr>
</table>
<sub>Also available in Vehicles: <strong>Attack Jeep</strong> and <strong>Pontoon Bridgelayer</strong>.</sub>

<h3>Aircraft</h3>
<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/aircraft.png" width="76" height="76" alt="Attack Helicopter portrait" /><br />
      <strong>Attack Helicopter</strong><br />
      <sub>Terrain-ignoring gunship with anti-armor rocket salvos</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/uav.png" width="76" height="76" alt="UAV portrait" /><br />
      <strong>UAV</strong><br />
      <sub>High-altitude reconnaissance &amp; 15-munition precision strikes</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/anti-tank-drone.png" width="76" height="76" alt="Anti-Tank Drone portrait" /><br />
      <strong>Anti-Tank Drone</strong><br />
      <sub>Airborne single-use strike vs tanks or infantry clusters</sub>
    </td>
  </tr>
</table>

<h3>Naval Forces</h3>
<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/gunboat.png" width="76" height="76" alt="Gunboat portrait" /><br />
      <strong>Gunboat</strong><br />
      <sub>Sea-lane warship · carries 4 Sentinels for amphibious landings</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/warship.png" width="76" height="76" alt="Warship portrait" /><br />
      <strong>Warship</strong><br />
      <sub>Heavy naval assault hull with long-range bombardment cannon</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/jet-ski.png" width="76" height="76" alt="Sentinel Jet Ski portrait" /><br />
      <strong>Sentinel Jet Ski</strong><br />
      <sub>Fast lightly armored watercraft for scouting &amp; coastal raids</sub>
    </td>
  </tr>
</table>

<h3>Support Units</h3>
<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/medic.png" width="76" height="76" alt="Medic portrait" /><br />
      <strong>Medic</strong><br />
      <sub>Continuous battlefield triage · compatible with Shared Tunnels</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/engineer.png" width="76" height="76" alt="Engineer portrait" /><br />
      <strong>Engineer</strong><br />
      <sub>Captures damaged enemy structures below 50% integrity</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/scout.png" width="76" height="76" alt="Scout portrait" /><br />
      <strong>Scout</strong><br />
      <sub>Wide-vision tactical reconnaissance unit</sub>
    </td>
  </tr>
</table>

<h3>Defensive Structures</h3>
<table>
  <tr>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/turret.png" width="76" height="76" alt="Turret portrait" /><br />
      <strong>Turret</strong><br />
      <sub>All-around base defense vs ground &amp; air</sub>
    </td>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/sniper-tower.png" width="76" height="76" alt="Sniper Tower portrait" /><br />
      <strong>Sniper Tower</strong><br />
      <sub>Long-range heavy tower with target priority</sub>
    </td>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/iron-dome.png" width="76" height="76" alt="Iron Dome portrait" /><br />
      <strong>Iron Dome</strong><br />
      <sub>Anti-air battery vs helicopters, drones &amp; airstrikes</sub>
    </td>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/wall.png" width="76" height="76" alt="Defensive Wall portrait" /><br />
      <strong>Defensive Wall</strong><br />
      <sub>Destructible barrier shaping ground paths</sub>
    </td>
    <td align="center" valign="top" width="20%">
      <img src="docs/readme/units/tunnel-entrance.png" width="76" height="76" alt="Tunnel Entrance portrait" /><br />
      <strong>Tunnel Entrance</strong><br />
      <sub>Subterranean transit for Sentinels &amp; Medics</sub>
    </td>
  </tr>
</table>
<sub>Also constructible: <strong>Observation Tower</strong> and <strong>Storm Beacon</strong>.</sub>

<h3>Economy &amp; Infrastructure</h3>
<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/headquarters.png" width="76" height="76" alt="Headquarters portrait" /><br />
      <strong>Headquarters</strong><br />
      <sub>Command center, unit production, HQ research &amp; abilities</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/refinery.png" width="76" height="76" alt="Refinery portrait" /><br />
      <strong>Refinery</strong><br />
      <sub>Forward crystal drop-off shortening harvester runs</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/crystal-extractor.png" width="76" height="76" alt="Crystal Extractor portrait" /><br />
      <strong>Crystal Extractor</strong><br />
      <sub>Automated direct mining beside crystal fields</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/port.png" width="76" height="76" alt="Port portrait" /><br />
      <strong>Port</strong><br />
      <sub>Coastal shipyard, fleet repair &amp; island Harvester hub</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/harvester.png" width="76" height="76" alt="Harvester portrait" /><br />
      <strong>Harvester</strong><br />
      <sub>Automated crystal collector powering base income</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/readme/units/heavy-harvester.png" width="76" height="76" alt="Harvester 3000 Pro Max portrait" /><br />
      <strong>Harvester 3000 Pro Max</strong><br />
      <sub>Armored heavy harvester carrying 3 loads per trip</sub>
    </td>
  </tr>
</table>
<sub>Also constructible: <strong>Repair Depot</strong> for repairing damaged ground vehicles.</sub>

<br />

Explore complete stats, counters, and hotkeys in the in-game **Almanac** or read the [Gameplay Guide](docs/gameplay.md).

<br />

## Battlefields

Terrain shapes every match — from river choke points and high-ground overlooks to cable-car valleys and island sea lanes.

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="apps/web/src/assets/map-previews/verdant-divide.jpg">
        <img src="apps/web/src/assets/map-previews/verdant-divide.jpg" alt="Verdant Divide battlefield map preview" width="100%" />
      </a>
      <br />
      <strong>Verdant Divide</strong> <code>72 × 48</code>
      <br />
      <sub>Competitive diagonal theater split by a winding river, central fortified island, 6 strategic bridges, mountain choke points, dense forest flanks, 8 crystal deposits, and 6 capturable observation overlooks.</sub>
    </td>
    <td width="50%" valign="top">
      <a href="apps/web/src/assets/map-previews/alpine-spring.jpg">
        <img src="apps/web/src/assets/map-previews/alpine-spring.jpg" alt="Alpine Spring battlefield map preview" width="100%" />
      </a>
      <br />
      <strong>Alpine Spring</strong> <code>40 × 28</code>
      <br />
      <sub>Tight symmetric mountain valley surrounding an impassable central lake. Rock cliffs frame two main ground lanes, twin cable-car stations, and 4 crystal deposits (two rich) that reward aggressive flanking.</sub>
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
      <sub>Fast-paced desert plateau featuring twin half-turn symmetric mesas with open infantry shoulders, rock borders, a central spring, and contested rich crystal fields built for rapid combined-arms clashes.</sub>
    </td>
    <td width="50%" valign="top">
      <a href="apps/web/src/assets/map-previews/tidal-reach.jpg">
        <img src="apps/web/src/assets/map-previews/tidal-reach.jpg" alt="Tidal Reach naval battlefield map preview" width="100%" />
      </a>
      <br />
      <strong>Tidal Reach</strong> <code>72 × 48</code>
      <br />
      <sub>Archipelago theater designed for Naval Warfare: two home islands separated by dual sea lanes around a resource-bearing central island with symmetric coastal Port sites for fleet and landing operations.</sub>
    </td>
  </tr>
</table>

> **Procedural Battlefields:** In addition to the four handcrafted maps, Branch &amp; Conquer includes a **deterministic seeded map generator** (`72 × 48`) that produces balanced rivers, bridges, forests, rock ridges, and crystal fields from any seed.

<br />

## Under the Hood

Branch &amp; Conquer separates presentation from rules at the package boundary. The entire game runs on a **fixed-tick deterministic simulation** (`packages/simulation`) with zero Phaser or browser dependencies, enabling repeatable matches, fair AI, headless testing, and verifiable replays.

<picture>
  <source srcset="docs/readme/architecture-dark.svg" type="image/svg+xml" />
  <img src="docs/readme/architecture-dark.png" alt="Branch &amp; Conquer Architecture Diagram separating Runtime Browser Client, Computer AI, Deterministic Simulation, Content &amp; Shared Contracts, and Offline Testing &amp; PBR Asset Tooling" width="100%" />
</picture>

<br />

### Runtime Systems

- **Deterministic Fixed-Tick Simulation (`packages/simulation`)** — Pure TypeScript engine governing pathfinding, crystal harvesting, production queues, directional armor, combat, and victory conditions independently of rendering frame rate.
- **Strict Command Validation** — Every player input and every **Computer Opponent (`packages/computer-ai`)** decision passes through the exact same legal command pipeline. The AI plays by the same rules as the human player.
- **Phaser + WebGL Presentation (`apps/web`)** — Handles WebGL terrain and sprite rendering, camera controls, selection, tactical HUD, Web Audio soundscape, and crash-safe autosave recovery checkpoints (`localStorage` every 1,200 ticks).
- **Replays &amp; Snapshots (`.bacreplay`)** — Matches serialize with `rulesFingerprint` verification, command logs, state hashes, and snapshot restore (`parseReplayFile` / `parseSavedGame`) for exact same-version playback and continuation.
- **Data-Driven Content &amp; Balance (`packages/content`, `packages/shared`)** — Unit specifications, balance constants, map layouts, and serializable contracts live in dedicated validated packages.

### Offline Verification &amp; Asset Tooling

- **Headless Testing, Combat Lab &amp; Benchmarks (`packages/testing`)** — Runs full Vitest simulation suites, pathfinding and group-movement benchmarks, and interactive unit-vs-unit balance trials (`pnpm lab tank,tank soldier,soldier`) without launching a browser.
- **PBR 3D Asset Pipeline (`tools/render-studio`, `tools/sprite-baker`)** — Offline Three.js studio that bakes 3D models, 128×128 unit portraits, and Poly Haven PBR terrain tiles into lightweight runtime atlases — never bundled into the browser client.
- **Automated Browser &amp; Soak Verification** — Playwright production and feature suites verify live builds, WebGL fallback handling, and extended match stability (`pnpm test:production`, `pnpm test:soak`).

Deep dives: [Architecture](docs/architecture.md) · [Testing &amp; Benchmarks](docs/testing.md) · [PBR Asset Pipeline](docs/pbr-integration.md) · [UI Design System](docs/ui-design-system.md)

<br />

## Getting Started

**Prerequisites:** [Node.js 24](.nvmrc) (`>=24 <25`) and `pnpm 11.25.0`. No API keys, cloud accounts, or external databases are required.

```bash
git clone https://github.com/oran-h/branch-and-conquer.git
cd branch-and-conquer
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed by Vite (default `http://localhost:5173`).

### Common Developer Commands

| Command                              | Purpose                                                                               |
| :----------------------------------- | :------------------------------------------------------------------------------------ |
| `pnpm dev`                           | Start the local Vite development server                                               |
| `pnpm check`                         | Run full verification (typecheck, lint, formatting, headless tests, production build) |
| `pnpm test`                          | Run headless Vitest simulation and unit tests                                         |
| `pnpm lab tank,tank soldier,soldier` | Run headless unit-vs-unit balance experiments in the Combat Lab CLI                   |
| `pnpm benchmark`                     | Run simulation performance benchmarks                                                 |

See [docs/getting-started.md](docs/getting-started.md) for troubleshooting and Playwright browser setup.

<br />

## Contributing

Branch &amp; Conquer is open to community contributions across engineering, design, and creative disciplines:

| Discipline                | Areas to Contribute                                                                  |
| :------------------------ | :----------------------------------------------------------------------------------- |
| **Engineering**           | Gameplay Development · Engine &amp; Simulation · Computer AI · Performance · Testing |
| **Design &amp; Content**  | Map Design · Game Balance · UI &amp; UX · Accessibility                              |
| **Art, Audio &amp; Docs** | 3D Art &amp; Animation · Audio · Documentation                                       |

Before opening a pull request, read [CONTRIBUTING.md](CONTRIBUTING.md) and review [GOVERNANCE.md](GOVERNANCE.md) to understand how proposals, reviews, and merges are coordinated by the project maintainer. You can browse active ideas in [docs/backlog.md](docs/backlog.md) or open an issue on [GitHub Issues](https://github.com/oran-h/branch-and-conquer/issues).

<br />

## Documentation &amp; Direction

| Resource                                             | Description                                                     |
| :--------------------------------------------------- | :-------------------------------------------------------------- |
| [docs/gameplay.md](docs/gameplay.md)                 | Mechanics, units, structures, upgrades, abilities, and controls |
| [docs/architecture.md](docs/architecture.md)         | Monorepo boundaries, simulation design, replays, and snapshots  |
| [docs/getting-started.md](docs/getting-started.md)   | Local development setup and troubleshooting                     |
| [docs/testing.md](docs/testing.md)                   | Headless tests, Combat Lab, benchmarks, and Playwright E2E      |
| [docs/pbr-integration.md](docs/pbr-integration.md)   | Offline Three.js Render Studio and PBR terrain/unit baking      |
| [docs/ui-design-system.md](docs/ui-design-system.md) | Official color palette, HUD surfaces, and UI conventions        |
| [docs/backlog.md](docs/backlog.md)                   | Public engineering and gameplay exploration directions          |
| [docs/decisions/](docs/decisions)                    | Architecture Decision Records (ADRs)                            |

<br />

## Credits &amp; License

Branch &amp; Conquer builds on the founding architecture and collective work of its original authors and contributors. See [CREDITS.md](CREDITS.md) for project origins and full contributor attribution.

- **Source Code:** Licensed under the [MIT License](LICENSE).
- **Third-Party Assets:** Fonts, audio, and PBR textures are documented with provenance and licenses in [ASSETS.md](ASSETS.md).
- **Community &amp; Security:** [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [GOVERNANCE.md](GOVERNANCE.md) · [SECURITY.md](SECURITY.md)

<br />

<div align="center">
  <strong>BUILD. COMMAND. CONQUER.</strong><br />
  <a href="https://branch-and-conquer.vercel.app/">▶ Launch Branch &amp; Conquer</a>
</div>
