# Branch & Conquer

**A real-time strategy game that runs in your browser.**

[![Play](https://img.shields.io/badge/play-live%20demo-2ea44f)](https://branch-and-conquer.vercel.app/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node 24](https://img.shields.io/badge/node-24-339933.svg)](.nvmrc)

Gather crystals, produce an army, defend your base, and destroy the computer opponent's headquarters. Branch & Conquer is built with TypeScript, Phaser, and a deterministic simulation that runs independently of the browser.

[Play now](https://branch-and-conquer.vercel.app/) · [Gameplay guide](docs/gameplay.md) · [Architecture](docs/architecture.md) · [Report an issue](https://github.com/oran-h/branch-and-conquer/issues/new/choose)

<table>
  <tr>
    <th>Where it started</th>
    <th>Where it is now</th>
  </tr>
  <tr>
    <td><a href="docs/images/battlefield.png"><img src="docs/images/battlefield.png" width="420" alt="The original game: a flat battlefield with a minimal command panel"></a></td>
    <td><a href="docs/images/battlefield-current.png"><img src="docs/images/battlefield-current.png" width="420" alt="The current game: rendered terrain, fog of war, and a tabbed command panel with unit portraits"></a></td>
  </tr>
</table>

The original screenshot stays fixed to show how far the game has come. Click either image for the full-size view.

## Features

- **Economy and production:** harvesters collect crystals and deliver them automatically, and the command panel queues your army.
- **Ground, air, and naval units:** infantry such as Sentinels, Medics, Grenadiers, RPG soldiers, and Machine Gunners; vehicles; Attack Helicopters; UAVs; and boats.
- **Base building:** Turrets, Sniper Towers, and Iron Domes, with repairs, airstrikes, map scans, and upgrades.
- **Shared tunnels:** build an underground link between two entrances that both players can use.
- **Four modes:** **Skirmish** against the computer opponent, **Survival** against scheduled waves, **Naval Warfare**, and **Sandbox**.
- **Maps and fog of war:** several battlefields, with weather and limited sight.
- **A fair opponent:** the computer player uses the same commands and rules as you.
- **Deterministic simulation:** matches use fixed ticks and stable IDs, so they can be replayed and continued from snapshots.

## Play

Open the [live game](https://branch-and-conquer.vercel.app/) in a modern desktop browser with WebGL. You need a keyboard and mouse; no account is required.

The in-game **Field manual** lists the controls, and the **Almanac** lists every unit. See the [gameplay guide](docs/gameplay.md) for the economy, combat details, and the full controls table.

## Quick start

You need **Node.js 24** and **pnpm 11.25.0**. If you use nvm, `nvm install` and `nvm use` select the version recorded in `.nvmrc`. If pnpm is missing, run `npm install --global pnpm@11.25.0`.

```sh
git clone https://github.com/oran-h/branch-and-conquer.git
cd branch-and-conquer
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed in your terminal. Development needs no API key, database, or cloud setup. See [getting started](docs/getting-started.md) for common setup problems.

## Project layout

| Location               | Responsibility                                            |
| ---------------------- | --------------------------------------------------------- |
| `apps/web`             | Phaser battlefield, input, interface, artwork, and sound  |
| `packages/simulation`  | Movement, harvesting, production, combat, and match rules |
| `packages/content`     | Unit definitions, balance values, and map layout          |
| `packages/computer-ai` | Opponent decisions expressed as player commands           |
| `packages/shared`      | State, command, and behavior types                        |
| `packages/testing`     | Headless scenarios and performance benchmarks             |

The simulation does not depend on Phaser or browser APIs. Read the [architecture](docs/architecture.md) before changing shared behavior.

## Development

```sh
pnpm check
```

This runs type checking, linting, formatting checks, simulation tests, and a production build. For gameplay or interface changes, also run the browser checks:

```sh
pnpm exec playwright install chromium
pnpm test:browser
pnpm test:production
```

Other useful commands: `pnpm benchmark` for performance work, and `pnpm test:match` for an accelerated full-match check. See the [testing guide](docs/testing.md) for details.

## Contributing

Report bugs and ideas through [GitHub issues](https://github.com/oran-h/branch-and-conquer/issues/new/choose), and search first to avoid duplicates. For code changes, fork the repository and follow [CONTRIBUTING](CONTRIBUTING.md), [the collaboration guide](docs/collaboration.md), and our [Code of Conduct](CODE_OF_CONDUCT.md). [Development directions](docs/backlog.md) lists ideas for what to build next.

For security vulnerabilities, see [SECURITY.md](SECURITY.md) rather than opening a public issue.

## Documentation

| Document                                     | Contents                                     |
| -------------------------------------------- | -------------------------------------------- |
| [Gameplay guide](docs/gameplay.md)           | Controls, economy, combat, and tunnels       |
| [Architecture](docs/architecture.md)         | Packages, simulation rules, and contracts    |
| [Collaboration](docs/collaboration.md)       | Where each system lives                      |
| [Testing](docs/testing.md)                   | Checks, browser tests, and benchmarks        |
| [UI design system](docs/ui-design-system.md) | Layout conventions and reusable controls     |
| [Decision records](docs/decisions)           | Why major design choices were made           |
| [Governance](GOVERNANCE.md)                  | Maintainer model, reviews, and merge policy  |
| [Security policy](SECURITY.md)               | Private vulnerability reporting and scope    |
| [Credits](CREDITS.md)                        | Founding authors, contributors, and licenses |

## License and assets

Original code and artwork are [MIT licensed](LICENSE). Check [asset attribution](ASSETS.md) and [credits](CREDITS.md), and record the source and license whenever you add third-party assets.
