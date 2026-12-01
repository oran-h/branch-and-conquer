# Branch & Conquer

**Build a real-time strategy game together.**

Branch & Conquer is the shared development project for **Advanced Systems Development Using AI**. You and your classmates will use AI coding agents to design features, change existing systems, review each other's work, and build one game through GitHub pull requests.

**Your goal is to make this an amazing game with as few bugs as possible.** You can add anything that improves it: new mechanics, units, buildings, maps, modes, visual design, sound, accessibility, opponent strategies, or entirely new ideas. You can also redesign existing systems and change the architecture.

**You are free to create new files, folders, classes, interfaces, packages, and entire systems.** You do not have to fit your ideas into the existing files. Add, reorganize, replace, or remove code as your contribution requires. The current project structure is a starting point that the class can evolve together.

The current game is a playable starting point: gather crystals, produce an army, protect your base, and destroy the computer opponent's headquarters. Take it further, coordinate with your classmates, and keep the whole game working as it grows.

[Play the current game](https://branch-and-conquer.david-kalmanson.workers.dev) · [Production screenshot gallery](https://github.com/dk8827/branch-and-conquer/blob/game-history/README.md) · [Private course repository](https://github.com/dk8827/branch-and-conquer)

<table>
  <tr>
    <th>Original</th>
    <th>Latest verified production</th>
  </tr>
  <tr>
    <td><a href="https://github.com/dk8827/branch-and-conquer/blob/86110f31e1b38ed8ac0573d9fcb84d88221bd326/docs/images/battlefield.png"><img src="https://github.com/dk8827/branch-and-conquer/blob/86110f31e1b38ed8ac0573d9fcb84d88221bd326/docs/images/battlefield.png?raw=true" width="420" alt="Original game screenshot: the early battlefield and command panel"></a></td>
    <td><a href="https://github.com/dk8827/branch-and-conquer/blob/game-history/images/latest.jpg"><img src="https://github.com/dk8827/branch-and-conquer/blob/game-history/images/latest.jpg?raw=true" width="420" alt="Latest verified production screenshot of Branch and Conquer"></a></td>
  </tr>
</table>

The original stays fixed; the latest image updates automatically after each verified production release. Click either image for the full-size view.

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

Before coding, check ownership, **assign yourself to an available issue and post a short scope, completion, and validation comment**. See [claim and coordinate](CONTRIBUTING.md#1-claim-and-coordinate) for competing claims, collaboration, and releasing work.

**You can start another issue while waiting for review.** Once your current PR is tested and ready for review, you may claim another available issue and begin work; you do not need to wait for a review, approval or merge. Keep one active implementation at a time: draft PRs count, but tested PRs awaiting review do not. You still own feedback and fixes on earlier PRs, so prioritize requested fixes and address outstanding repairs before starting further work. Reviewing classmates' PRs also helps everyone move forward.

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

Play your change as well. Use `pnpm benchmark` for performance work. `pnpm test:match` runs the accelerated complete-match check; `pnpm test:soak` is the optional longer real-time diagnostic. The required browser commands share a ten-minute budget per verified revision; that does not bound the full review and release. Build and testing details are in [the testing guide](docs/testing.md).

## Play

Elapsed match time stays in the top bar while you scroll the command panel. The clock pauses with the match and resets when you restart. Scroll up or down over the battlefield to zoom gently around the center of the view. Scroll sideways to pan left or right. Pinch on a trackpad to zoom toward the pointer. Near map edges, the camera keeps the view inside its bounds.

The camera controls above the minimap show the current zoom percentage. Use **− / +** to zoom around the center of your view, or **Fit map** to see the entire battlefield. Fit map keeps the overview complete when you resize the window; moving or zooming the camera returns to normal navigation. Tab between the buttons and press Enter or Space to activate them. These controls also work while paused and while inspecting a completed match.

Harvesters collect crystals and deliver them automatically. Use the command panel to produce your army; the in-game **Almanac** and **Field manual** list every unit, generated from the game data, so this overview only highlights a few. A Medic fights weakly, but it heals the most wounded troops around it with every shot and keeps treating them between fights. A Grenadier's grenade bursts on its target and damages every enemy unit and building on the ground in the blast, never your own. The Harvester 3000 Pro Max carries three loads per trip and shrugs off rifle fire, but it is slow and expensive: worth it for far crystal fields, not next to your base. An RPG soldier's rockets hit only vehicles (Tanks, Artillery, Harvesters and Gunboats) and buildings you order it to attack, never infantry. Your first two harvest units (Harvesters and Heavy Harvesters, alive or queued) cost their base price; each further one costs 100 credits more, and losing, selling or cancelling one lowers the price again. Selling refunds half the base price, whatever was paid. Cancelling a queued unit refunds the part not yet built; a finished unit still waiting for a free exit refunds its full price. A Machine Gunner fires only after it stands still for a moment to set up: strong holding a line against infantry, helpless on the move. Destroy the red headquarters to win.

**Survival** (main menu, issue #230): red keeps only its headquarters and does not harvest. After a one-minute build-up, three waves arrive one minute apart; red is credited exactly each wave's price and produces it through the ordinary production rules, then attack-moves it toward your headquarters. The top bar shows "Wave N/3" and the countdown. Destroy every wave unit to win; the red headquarters cannot be destroyed in Survival, and losing your headquarters ends the run.

| Control                                | Action                                             |
| -------------------------------------- | -------------------------------------------------- |
| Left click / drag                      | Select one / multiple units                        |
| Shift + select                         | Add to your selection                              |
| Right click ground, enemy, or crystals | Move, attack, or harvest                           |
| Right click a friendly Harvester       | Escort it with selected combat units               |
| Place mine (one Sentinel selected)     | Spend 50 credits to mark its current tile          |
| Units selected → ⚡ Stim button, or K  | Combat Stim: they fire 1.3× faster for 10 s        |
| Headquarters → Build Turret → click    | Build a turret near your base (270 credits)        |
| Headquarters → Build Sniper Tower      | A long-range tower near your base (300 credits)    |
| Headquarters → Build Iron Dome         | An anti-air battery near your base (300 credits)   |
| Damaged building → Repair              | Restore health over 10 s (cost scales with damage) |
| Sell (units or buildings near base)    | Refund half the price, scaled by health and shield |
| Headquarters → Airstrike → left click  | Call a three-missile flyover (150 credits)         |
| Headquarters → Map scan                | Reveal the whole map for 5 s (600 credits)         |
| Headquarters → Sentinel Weapons        | Research +3 Sentinel damage (150 credits, 30 s)    |
| Headquarters → Base Blast (twice)      | Once per match: 200 damage in 6.5 tiles, after 4 s |
| Headquarters selected + right click    | Set the rally point for new combat units           |
| Patrol, then click                     | Patrol between the starting tile and destination   |
| E, then click / X                      | Attack move / stop                                 |
| Headquarters selected + R / T / C      | Queue a Sentinel / Tank / Harvester                |
| Headquarters selected + F / Q / Z      | Place or cancel a Turret / Sniper Tower / Port     |
| G                                      | Select all combat units                            |
| N / Shift + N                          | Switch to the next / previous single combat unit   |
| Shift + 1–9 / 1–9                      | Save / select a control group                      |
| 1–9 twice quickly                      | Select a control group and centre on it            |
| WASD or arrows / mouse wheel           | Pan / zoom                                         |
| Click or drag the minimap              | Move the camera                                    |
| Double-click the minimap               | Move the camera there and zoom in to a close-up    |
| E or Patrol, then click the minimap    | Attack-move or patrol to that point                |
| H / Escape                             | Select and focus headquarters / clear selection    |
| U                                      | Centre on the latest attack or loss (last 30 s)    |
| B                                      | Return to the view left by H or Headquarters       |
| Space                                  | Pause; restart is available in the pause panel     |

Turrets, Sniper Towers, and Iron Domes can be placed on open ground within 8 tiles of your headquarters. A Turret takes 12 seconds to build and a Sniper Tower 15; each stays inactive until finished, and a player can place one building every 20 seconds, so defenses need to be planned ahead. A Sniper Tower reaches 7 tiles, much farther than a Turret, but fires one heavy shot every 4 seconds; the ring on its platform shows the reload, and a group that rushes it in between can destroy it. Units path around buildings, and enemies can destroy them with weapons or airstrikes. Damaged buildings can be repaired: the price is proportional to the damage, health returns over 10 seconds, and each building can be repaired again 30 seconds after a repair starts.

An Attack Helicopter flies in a straight line over rocks, buildings, and ground units, so it can raid Harvesters and escape over terrain nothing else can cross. Its rockets hit its target and up to three enemies next to it, and they are strong against Tanks. Against another flyer it fires its chin gun instead, for 60% of the damage and without splash, so helicopters can fight each other. Flak Trucks, Turrets, Iron Domes, Gunboats and other helicopters can shoot it down. A Gunboat deals 75% damage against a helicopter, so boats are safer when they engage together. Mines and airstrikes do not affect it. When it is destroyed it spins and falls for a moment, and the wreck damages every ground unit and building beneath it, of either side. Its shadow shows where it is on the ground; click the helicopter itself to select it. The computer opponent builds helicopters too: a few once its army has grown (not in the first three minutes), and more as soon as it sees yours. It hunts the helicopters of yours it can see, then raids the Harvesters it can see, preferring targets with less observed anti-air cover and attacking a guarded one only with more helicopters than its guards. Any helicopter, yours or the opponent's, breaks off what it is doing to fight an enemy helicopter that comes within its sight, and carries on afterwards; only a plain move order keeps it flying past.

An Iron Dome is built like a Turret (300 credits, 14 seconds) but can only shoot the air. One shot destroys an Attack Helicopter, and it shoots an enemy airstrike's plane down as soon as the plane comes within 6 tiles, so the plane releases no more missiles; any it had already released still land. The plane always arrives from the enemy's side, so place the dome toward that approach: it protects what lies behind it, and a dome that only reaches the plane after it has released its missiles does not save the target. It also shoots down enemy strike and recon drones that fly within range. It reloads in 1.5 seconds, shared by all of these targets, and cannot hurt anything on the ground, so pair it with a Turret or Sentinels.

A UAV (400 credits, 20 seconds) flies far above the battlefield. Right click ground to send it to an area: it circles there and reveals what it overflies. It never fires by itself; right click a ground target and it fires one of its 15 munitions every 2 seconds until the target is gone. With none left it flies home, rearms for 15 seconds at the headquarters and returns to its area, and Return to rearm sends it home early. Only Attack Helicopters and Iron Domes can target and fire at the UAV directly. Base Blast also damages any UAV within its radius, including your own.

The plane drops on the selected tile and each horizontal neighbor. Each missile deals 80 damage to friendly and enemy units and buildings on its tile at impact; headquarters are not damaged. Escape or right click cancels targeting before purchase.

The in-game **Field manual** has the full controls. Current play targets desktop keyboard and mouse in a modern browser with WebGL graphics available. The Canvas battlefield renderer is not supported. If graphics cannot start, the game shows browser/acceleration guidance and a Retry action.

## Shared tunnels

Select headquarters and choose **Build shared tunnel**, then click two entrance tiles. The horizontal-then-vertical route costs **20 credits per underground block**, excluding entrances; the preview shows the price and build time before purchase. Construction takes **2 seconds per underground block** (five blocks take 10 seconds), and both entrances are protected from enemy weapons and airstrikes until the whole connection is finished. The first entrance stays near your headquarters. Both players can use the completed connection, although only its builder pays. Only ordinary Sentinels and Medics enter: select them and right-click either entrance. They move at **80% speed**, fight and heal inside their own tunnel, then continue and exit automatically. Route rings and the Shared tunnels panel show troops underground. Occupied exits wait; losing either entrance collapses the tunnel and returns survivors to their original side. Use attack mode to attack an enemy entrance. Canceling an unfinished entrance refunds the unbuilt fraction of the paid pair.

See [the tunnel design](docs/decisions/005-shared-tunnel-combat.md) for placement, combat and snapshot rules.

## License and assets

Original code and artwork are [MIT licensed](LICENSE). Check [asset attribution](ASSETS.md) and record the source and license whenever you add third-party assets.
