# 003: Shared content, bounded diagnostics, and verification of built assets

## Context

Many contributors will add content and change balance. Copying unit names, costs, production times, and supported kinds into UI and command branches creates avoidable inconsistencies and merge conflicts. Development-server checks alone do not establish that a deployable build works.

## Decision

Use the content catalog for production controls and capability checks, and an explicit browser presentation catalog for artwork and sizing. Keep behavior dispatch small and typed; specialized mechanics may extend or replace it. Preserve the browser-independent simulation and minimal starter roster.

Test the built game independently of the development hook. Preserve the verified build and failure evidence in CI. Publish that same artifact after a successful main-branch check, with credentials available only to a main-only deployment environment. Identify releases by their source commit and verify the hosted revision after deployment.

Expose an opt-in diagnostic download containing the build, current game snapshot, and at most 200 accepted commands. It is local investigation data, not telemetry, an upload API, or a full replay recorder.

## Consequences

Content changes propagate through production UI and validation. New entity types still require intentional design, artwork, and tests. Maintainers can reproduce and inspect the artifact they publish. Diagnostics give contributors useful evidence while keeping the initial game small.
