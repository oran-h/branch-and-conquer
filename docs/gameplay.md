# Gameplay guide

This guide covers how a match plays, the controls, and a few mechanics in detail. The in-game **Almanac** and **Field manual** list every unit and are generated from the game data.

## Overview and controls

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

See [the tunnel design](decisions/005-shared-tunnel-combat.md) for placement, combat and snapshot rules.
