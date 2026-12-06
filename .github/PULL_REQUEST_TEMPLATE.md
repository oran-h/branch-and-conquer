## Problem and resulting behavior

Closes #

Explain the behavior before and after this change and how it meets the issue's acceptance criteria.

## Design and integration

Describe important decisions, affected systems and shared contracts, and dependencies on other PRs.

## Validation

List the checks you ran and their results. Include relevant scenarios, gameplay observations, screenshots, or measurements. State any validation you could not complete.

For changes affecting the UI (directly or via new units, buildings, abilities, upgrades, resources, or modes): note alignment with `docs/ui-design-system.md` where applicable, verify at `1366×768` and `1920×1080`, and attach screenshots for visible changes.

## PBR Asset Compliance

If this PR adds or changes units, buildings, upgrades, or visual assets, state:

- Which entities were added or changed
- Which battlefield sheets / hero portraits were baked or updated
- Whether both team variants are present
- `pnpm art:verify` (or focused art/ownership tests) results
- Any new fallbacks or registry exceptions, with reason and linked issue
- Where review screenshots live

## AI-generated code review

Explain how you reviewed the generated implementation, checked its assumptions, and validated the important interactions. Note remaining limitations.

## Related work

Link earlier PRs or other contributors' implementations this change builds on, and explain the repair, improvement, or integration where relevant.
