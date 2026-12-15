# 002: Feature-local modules for parallel contributions

## Context

Many contributors will extend and change the same game. Concentrating simulation rules, browser controls, presentation, and content in a few large files makes unrelated work compete for the same edit locations.

## Decision

Keep package entrypoints as public API and composition boundaries. Separate simulation commands, movement, harvesting, combat, production, outcomes, initialization, and serialization into focused modules. Group scenario files by the subsystem they exercise.

Use browser controller and renderer classes for match lifecycle, input, camera, entity rendering, effects, and interface panels. Separate unit artwork, map content, definitions, and stylesheet concerns so contributors can work on them independently.

Authoritative state stays plain and serializable. Classes organize browser behavior; they do not replace the simulation's data model with renderer-owned state. Existing package imports and command behavior remain compatible.

## Consequences

Contributors can add modules near the feature they change, and focused tests can live beside related scenarios. Shared type and API changes still need coordination across consumers. The structure can evolve with the game; new mechanics and architectural redesigns remain welcome.

The initial refactor retained the simulation benchmark state hash `895b8310` for the same 200-unit, 1,000-tick workload, and existing headless and browser checks passed.
