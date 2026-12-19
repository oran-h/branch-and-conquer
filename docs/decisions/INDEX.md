# Architecture Decision Records (ADRs)

ADRs capture why significant architectural, contract, or boundary decisions were made in Branch & Conquer. Keep existing ADRs immutable in spirit: when a later decision replaces an earlier one, add a new numbered ADR that references the superseded record instead of deleting history.

Use [TEMPLATE.md](TEMPLATE.md) when proposing a new ADR, and add it to the index below in the same PR.

| ID  | Decision                                                                                 | Status | Scope                                       |
| --- | ---------------------------------------------------------------------------------------- | ------ | ------------------------------------------- |
| 001 | [Independent simulation and a compact starting ruleset](001-minimal-starter.md)          | active | Engine separation, deterministic tick model |
| 002 | [Feature-local modules for parallel contributions](002-module-boundaries.md)             | active | Package layout, serializable state contract |
| 003 | [Shared content, bounded diagnostics, and verification](003-content-and-verification.md) | active | Content definitions, build/test boundaries  |
| 004 | [Require WebGL for the battlefield](004-webgl-browser-support.md)                        | active | Phaser 4 WebGL-only renderer & recovery UX  |
| 005 | [Shared tunnels and underground combat](005-shared-tunnel-combat.md)                     | active | Underground containment, combat & snapshots |
