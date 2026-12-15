# Naval fleet

In Naval Warfare, select a completed Port to build a surface fleet:

| Unit             | Credits | Build time | Role                                          |
| ---------------- | ------: | ---------: | --------------------------------------------- |
| Sentinel Jet Ski |     160 |  8 seconds | Fast, lightly armored rifle scout and raider  |
| Gunboat          |     250 | 15 seconds | Medium cannon ship with anti-air cover        |
| Warship          |     650 | 24 seconds | Slow, heavily armored, long-range cannon ship |

The new hulls use the existing water movement, Port queue, population,
targeting and armor rules. They fire at surface targets and sail beneath
bridges. The Sentinel is part of the Jet Ski unit; there are no boarding or
disembarking orders. The new hulls are exclusive to Naval Warfare.
Values are an initial balance pass and need play feedback.

Both hulls declare movement and weapon capabilities through the shared
content contract. Their speeds, damage, ranges and firing intervals remain
unchanged; active route and reload state use the same capability-based save
restoration as the other units.

Gunboats retain their reduced-damage anti-air cannon against helicopters;
the new hulls cannot shoot aircraft. Each new hull has a distinct firing cue
through the shared combat mixer, with the soundtrack, channel controls and
observed-event privacy rules retained from main.

The opponent recruits a mix of one Jet Ski, two Gunboats and one Warship,
replenishing losses from its observed fleet. It saves for heavy hulls while
home deposits remain and spends its remaining credits on affordable craft
after depletion. Each hull type receives a firing position suited to its
weapon range. Decisions use ordinary validated commands and no private
unsaved counters.

The new 16-heading sprites are original procedural models, including the
seated Sentinel, with blue and red faction paint. Rebuild only these assets:

```sh
node tools/render-studio/bake-roster.mjs jet-ski,warship
```

Production categories share a fixed scrolling viewport: 160 pixels below
900-pixel viewport height, 224 pixels at or above it. Short categories retain
the empty space and longer categories scroll inside it, so switching tabs
does not move the queue heading.
The description and credit-hint area also keeps a fixed height and scrolls
internally, so longer text does not displace the queue.
The production area reserves room for its queue. Unit actions scroll inside
the selection card when detailed unit information needs more space.

New content changes the existing save rules fingerprint. Saves from this
content version continue deterministically; earlier rules versions are
rejected by the existing compatibility check.
