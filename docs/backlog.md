# Development directions

The class decides how Branch & Conquer develops. You can add anything that makes it an amazing game with as few bugs as possible, including ideas beyond this list and changes to existing systems. These directions are suggestions to help you explore. Check GitHub issues and open PRs to coordinate scope, dependencies, and claims.

## Bases and economy

- Building placement and construction, including costs, cancellation, occupancy, and navigation changes.
- Refineries, barracks, and factories that separate the headquarters' current responsibilities.
- Power supply, production restrictions, repairs, research, and expansion.

## Units and combat

- Armored units, artillery, aircraft, or transports with distinct tactical roles.
- Shields, splash damage, anti-air targeting, healing, or abilities with defined interactions.
- Target selection, combat feedback, and balance supported by playable scenarios.

## World and movement

- Group movement, formations, congestion recovery, or measured pathfinding improvements.
- Terrain costs, new movement types, and destructible routes.
- New maps or objectives with reproducible, balanced starting conditions.

## Opponent decisions

- Scouting and observations, including integration with fog of war if introduced.
- Expansion, resource protection, defensive decisions, and coordinated attacks.
- Strategic choices that adapt to the player's behavior while following the same game rules.

## Interface and presentation

- Minimap, control groups, queue management, and configurable controls.
- Keyboard access, readable feedback, and clearer explanations for unavailable actions.
- Artwork, animation, sound, and effects tied to authoritative game events.

## Engineering and integration

Reproduce defects, improve performance, refactor awkward contracts, or connect features that were developed independently. After a feature merges, look for useful interactions with other contributors' work. A concrete repair or integration can make a substantial contribution.

An implementation issue should establish the objective, why it matters, dependencies, acceptance criteria, validation approach, and any maintainer decision needed. Keep unverified problems framed as investigations until you can reproduce them. Follow [the claim process](../CONTRIBUTING.md#1-claim-and-coordinate): check ownership, assign yourself to available work, and comment with scope, completion criteria, and validation. Discuss decisions affecting others before coding; this document does not reserve a task for anyone.
