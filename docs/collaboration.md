# Working together

Many contributors develop this game together. Every part of the game is open to improvement. Coordinate changes through issues and PRs, divide large ideas into reviewable steps, and keep the combined result fun and reliable.

Follow [CONTRIBUTING](../CONTRIBUTING.md) for reporting findings, recording claims, coordinating dependencies, and responding to PR reviews.

## Find the relevant module

| Work area                                              | Source location                                                                                                                |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| New unit definitions and balance                       | `packages/content/src/units/` and `rules.ts`                                                                                   |
| Maps and terrain layout                                | `packages/content/src/maps/`                                                                                                   |
| Input command validation and execution                 | `packages/simulation/src/commands/`                                                                                            |
| Movement, harvesting, combat, production, and outcomes | Separate files in `packages/simulation/src/systems/`                                                                           |
| Match initialization and tick order                    | `packages/simulation/src/create-game.ts` and `step.ts`                                                                         |
| Entity, command, world, and state contracts            | Separate files in `packages/shared/src/`                                                                                       |
| Opponent decisions                                     | `packages/computer-ai/src/`                                                                                                    |
| Browser match lifecycle and simulation loop            | `apps/web/src/game/`                                                                                                           |
| Match replay (recording, rebuilding, viewer)           | `apps/web/src/replay/`, `apps/web/src/ui/replay-bar.ts`                                                                        |
| Selection, orders, keyboard, and pointer input         | `apps/web/src/input/`                                                                                                          |
| Camera behavior                                        | `apps/web/src/camera/`                                                                                                         |
| Entity drawing, feedback, and combat effects           | `apps/web/src/rendering/`                                                                                                      |
| Unit artwork and terrain textures                      | `apps/web/src/art/`                                                                                                            |
| Interface panels, controls, and layout                 | `apps/web/src/ui/`                                                                                                             |
| Almanac (troop and building guide)                     | `apps/web/src/ui/almanac-data.ts` reads stats from `DEFINITIONS` and `rules.ts`; add a role sentence to `ROLES` for a new kind |
| Interface styling                                      | Separate files in `apps/web/src/styles/`                                                                                       |
| Behavioral regression scenarios                        | Separate command, economy, movement, combat, replay, and opponent files in `packages/testing/src/`                             |

This source map describes the current structure, which you are free to extend or redesign. Create new files, folders, classes, interfaces, packages, or entire systems as needed. You can move, replace, or remove existing code too; your ideas do not have to fit into the files listed here.

Entrypoints connect these modules and expose package APIs. Put new behavior in its own relevant module, and keep entrypoints focused on composition. A new feature may require coordinated changes across multiple areas.

## Coordinate shared changes

Check related issues and open PRs before changing a shared type or behavior. Link dependencies and agree on the interface with affected contributors. If your feature needs a contract change, include the updated consumers and document the migration in the PR.

Keep source files focused on one responsibility. Use classes, interfaces, composition, or inheritance where they make that responsibility clearer. Split a growing controller or system when unrelated work starts accumulating there. File boundaries help parallel work; avoid creating empty layers just to increase the file count.

Shared files have shared ownership. Anyone can improve them through the review process. Keep unrelated formatting and rewrites out of a feature PR so other contributors can merge and review it more easily. Resolve conflicts by preserving both features' intended behavior and rerunning their scenarios.

## Keep the combined game reliable

Test how your feature interacts with existing systems, including other contributors' recent changes. Repairs and regression tests are valuable contributions. Reproduce suspected bugs before treating them as established defects.

Add scenarios near the subsystem they exercise, and put larger integration scenarios in a separate descriptive test file. Run the full checks before review. Play the affected behavior and a complete match when a change can affect the economy, combat, navigation, or outcomes.

Explain the resulting gameplay and the evidence supporting it. The aim is a game players can enjoy and show to others, supported by code that the next contributor can confidently change.
