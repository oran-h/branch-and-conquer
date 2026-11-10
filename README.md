# Branch & Conquer

**Build a real-time strategy game together.**

Branch & Conquer is the shared development project for **Advanced Systems Development Using AI**. You and your classmates will use AI coding agents to design features, change existing systems, review each other's work, and build one game through GitHub pull requests.

**Your goal is to make this an amazing game with as few bugs as possible.** You can add anything that improves it: new mechanics, units, buildings, maps, modes, visual design, sound, accessibility, opponent strategies, or entirely new ideas. You can also redesign existing systems and change the architecture.

**You are free to create new files, folders, classes, interfaces, packages, and entire systems.** You do not have to fit your ideas into the existing files. Add, reorganize, replace, or remove code as your contribution requires. The current project structure is a starting point that the class can evolve together.

The current game is a playable starting point: gather crystals, produce an army, protect your base, and destroy the computer opponent's headquarters. Take it further, coordinate with your classmates, and keep the whole game working as it grows.

[Play the current game](https://branch-and-conquer.david-kalmanson.workers.dev) · [Production screenshot gallery](https://github.com/dk8827/branch-and-conquer/blob/game-history/README.md) · [Private course repository](https://github.com/dk8827/branch-and-conquer)

![A skirmish on Verdant Divide, with the battlefield and unit command panel](docs/images/battlefield.png)

## Get the game running

Clone [the course repository](https://github.com/dk8827/branch-and-conquer) and open its folder. You need **Node.js 24** and **pnpm 11.25.0**. If pnpm is not installed, run `npm install --global pnpm@11.25.0` after installing Node.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed in your terminal. The game runs in your browser; you do not need an account, API key, database, or cloud setup to develop it.

If you use nvm, `nvm install` and `nvm use` select the version recorded in `.nvmrc`. See [getting started](docs/student-guide.md) for the first-session checklist and common setup problems.

## Contributing

**Whenever you find a bug or have an improvement idea, [create a GitHub issue](https://github.com/dk8827/branch-and-conquer/issues/new/choose).** Search first and add to an existing issue when appropriate. You can report something without implementing it.

About 70 students will develop this game using AI coding agents. Follow [CONTRIBUTING](CONTRIBUTING.md) for the working issue-claim process, validation, and PR review. Maintainers review periodically and merge ready contributions or request fixes on the same PR. You are responsible for understanding and validating your agent's work.

Before coding, check ownership, **assign yourself to an available issue and post a short scope, completion, and validation comment**. Keep one active implementation at a time; you may claim another once its PR is tested and ready for review. See [claim and coordinate](CONTRIBUTING.md#1-claim-and-coordinate) for competing claims, collaboration, and releasing work.

Each student must create at least **5 significant PRs**, open at least **5 useful issues**, and submit substantive reviews on at least **5 classmates' PRs**. See [what counts and what to submit](CONTRIBUTING.md#individual-contribution-requirements). Submit your individual PDF to Moodle only at the end of the assignment.

See [the source map](docs/collaboration.md) to find a system and [development directions](docs/backlog.md) for possible contributions. Those ideas are suggestions; the game and its structure are yours to evolve.

## Find your way around

| Location               | Responsibility                                            |
| ---------------------- | --------------------------------------------------------- |
| `apps/web`             | Phaser battlefield, input, interface, artwork, and sound  |
| `packages/simulation`  | Movement, harvesting, production, combat, and match rules |
| `packages/content`     | Unit definitions, balance values, and map layout          |
| `packages/computer-ai` | Opponent decisions expressed as player commands           |
| `packages/shared`      | State, command, and behavior types                        |
| `packages/testing`     | Headless scenarios and performance benchmark              |

The simulation runs independently of the browser. Read [the architecture](docs/architecture.md) before changing shared behavior, and [testing](docs/testing.md) before opening a PR.

## Check your changes

```sh
pnpm check
```

This runs type checking, linting, formatting checks, simulation tests, and a production build. For gameplay or interface changes, also run the browser checks:

```sh
pnpm exec playwright install chromium
pnpm test:browser
pnpm test:production
```

Play your change as well. Use `pnpm benchmark` for performance work and `pnpm test:match` for the longer, real-time match check. Build and testing details are in [the testing guide](docs/testing.md).

## Play

Harvesters collect crystals and deliver them automatically. Use the command panel to produce harvesters and Sentinels. Destroy the red headquarters to win.

| Control                                | Action                                         |
| -------------------------------------- | ---------------------------------------------- |
| Left click / drag                      | Select one / multiple units                    |
| Shift + select                         | Add to your selection                          |
| Right click ground, enemy, or crystals | Move, attack, or harvest                       |
| E, then click / X                      | Attack move / stop                             |
| WASD or arrows / mouse wheel           | Pan / zoom                                     |
| H / Escape                             | Focus headquarters / clear selection           |
| Space                                  | Pause; restart is available in the pause panel |

The in-game **Field manual** has the full controls. Current play targets desktop keyboard and mouse.

## License and assets

Original code and artwork are [MIT licensed](LICENSE). Check [asset attribution](ASSETS.md) and record the source and license whenever you add third-party assets.
