# Contributing to Branch & Conquer

Branch & Conquer is an open-source real-time strategy game. Contributions are welcome: new mechanics, units, maps, modes, artwork, sound, accessibility, opponent strategies, performance, tests, documentation, and bug fixes. You can create new files, folders, classes, interfaces, packages, and entire systems; reorganize or replace existing code; and propose new directions. Coordinate changes that affect other contributors, and keep the combined game working.

## Report bugs and improvement ideas

When you find a bug or have an idea, [create a GitHub issue](https://github.com/oran-h/branch-and-conquer/issues/new/choose), even if you will not implement it. Search first and add evidence or suggestions to an existing issue when it already covers the finding.

Use **Bug report** for expected behavior, observed behavior, and reproduction steps. The game's Field manual links to a report with the build identifier filled in and offers a diagnostic JSON download. Review the file before attaching it: it contains game state, recent commands, and browser information. If reproduction is uncertain, explain what you observed and what remains unknown.

Use **Improvement idea** for a quick suggestion and why it would help. You do not need a finished design, acceptance criteria, or a testing plan to share an idea. Use **Implementation proposal** when you are ready to develop the scope, dependencies, acceptance criteria, and validation approach. Discuss those details on the same issue as an idea develops; a second issue is optional.

Reporting an issue does not reserve the work or commit you to implementing it.

## 1. Claim and coordinate

Choose an issue or open one for your contribution. Read its assignee, recent comments, related issues, and open PRs before claiming. An existing owner or earlier valid claim takes precedence; creating an issue alone does not claim it.

**Post a short scope comment before coding (and assign yourself if you have permission).** External contributors do not have write or self-assignment permissions by default, so posting your scope comment on the issue is the authoritative way to record a claim. Your comment should say what you will implement, what establishes completion, and how you will validate it. For example:

> Claiming this issue. I will add keyboard navigation to the pause menu. Scope excludes battlefield controls. Complete when every menu action is reachable and focus returns correctly after closing. I will validate keyboard-only use, mouse use, and restarting a match.

Refresh after posting to check for a competing claim. For simultaneous claims on available work, the earliest valid scope comment takes precedence. Agree on separate scope or ask the maintainer to resolve a dispute before either implementation proceeds. Never remove another owner's assignment or add yourself to their task without agreement.

**Keep one active implementation at a time.** Unfinished work, including a draft PR, counts as an active implementation. A tested, ready-for-review PR that is waiting for review does not, so you can claim another issue once your current PR is ready. You remain responsible for responses and fixes on every earlier PR: prioritize requested fixes before starting further work, and do not reserve several future tasks at once.

**Each issue has one primary owner.** For shared work, name the primary owner and describe each collaborator's responsibility. Divide large tasks into linked issues with separate owners when useful. Coordinate dependencies and shared contracts before coding.

Post meaningful progress or blockers on the issue. If you stop, leave a release comment explaining what remains and remove your assignment when possible. Before taking over apparently inactive work, ask its owner on the issue. Maintainers can help resolve an unanswered claim, but inactivity alone does not expire it automatically. Do not silently replace its owner.

Keep your assignment while the PR is under review, including while making requested fixes, and link the PR on the issue. After a completed contribution merges, close the issue and release the claim. For partial work, state what remains and whether you are continuing or releasing it. A closed, unmerged PR also needs an explicit continuation or release note.

GitHub assignments show responsibility but do not enforce exclusive ownership. The scope comment records the agreement. Discuss large architectural changes and shared-interface changes with affected contributors and maintainers before committing to the approach, and split larger ideas into reviewable steps.

Labels help people scan the queue: `idea` for discussion, `ready` for a scoped task, `in-progress` for active work, and `needs-review` for an open PR awaiting review. Keep them and the issue's assignee current. A label alone does not reserve work.

## 2. Develop on a fork and branch

Fork the repository, start from current `main`, and work on a dedicated branch. If you use an AI coding agent, give it the issue, this workflow, and the relevant architecture. You remain responsible for understanding the generated code, its design decisions, interactions, tests, and limitations.

All participation is governed by our [Code of Conduct](CODE_OF_CONDUCT.md) and [Governance](GOVERNANCE.md). Report security vulnerabilities privately via [SECURITY.md](SECURITY.md).

Keep the PR focused. Create modules where they give behavior a clear responsibility. Update all affected consumers when changing a shared contract, and update documentation and asset attribution when relevant. See [the source map](docs/collaboration.md).

## 3. Validate

Run `pnpm check`. For gameplay or interface changes, also run `pnpm test:production` after building. Use `pnpm test:browser` as an additional development diagnostic when relevant. Play the affected behavior. New rules need meaningful interaction scenarios; repaired bugs need a regression case that fails before the fix. Measure performance changes before and after.

Use [the testing guide](docs/testing.md) for commands, diagnostics, browser checks, and complete-match validation. Report failed or unavailable checks honestly.

## 4. Open a PR

Link the issue. Explain the problem, resulting behavior, important design decisions, integration effects, validation evidence, and remaining limitations. Include screenshots or a recording when useful. Link other contributors' earlier work when extending, repairing, or integrating it.

Open a draft as soon as there is a useful patch to discuss, including while longer checks run, and keep it in draft while work is incomplete or blocked. When ready, request a maintainer review and label it `needs-review`. Reviews from other contributors are welcome: inspect the change and relevant behavior, check its evidence, and give specific feedback.

Maintainers run the required validation in isolated cloud verification jobs via [`Merge lane`](docs/merge-lane.md). Required checks are derived from the changed files; gameplay, shared-contract, and relevant build changes also require an accelerated complete-match browser test that actually passes. GitHub's required `merge-gate` check accepts only isolated verification for the current PR head, live `main` base, and exact merge candidate. A later push or changed base requires fresh verification. Contributor-reported results and peer approvals support the review but do not replace that gate. Reviews happen periodically, and there is no guaranteed response time. The required browser commands together have a ten-minute budget per verified revision. Do not substitute optional diagnostics for required checks or hide failed checks.

Configuration, dependency, workflow, and publishing changes are open to contributions. They receive an additional focused control review. Explain changes to permissions, build execution, deployment targets, costs, or verification explicitly. Decisions about access and spending remain with the project owner.

## 5. Review and integrate

Maintainers review PRs periodically. If the contribution fits the game, the review is satisfactory, and required checks pass, it can be merged. Otherwise, reviewers leave comments and change requests explaining what to fix.

Push fixes to the same PR branch, rerun relevant checks, and reply to the comments. Ask for clarification on the PR when needed, then request another review. Resolve conversations once their concerns have been addressed. Only maintainers merge into `main`; do not merge your own PR or bypass checks. Changes to shared contracts, workflows, dependencies, and publishing require maintainer review.

Before merging, update the branch from current `main` when required and rerun checks; a prior green result does not establish that a different revision works. Use `Closes #123` only when the PR completes that issue's acceptance criteria. For partial work use `Refs #123`, and keep the issue open for the remaining scope.

When an issue or PR is waiting for an action, @mention the responsible person, say what they should do, and state what will resolve the wait. Tag the maintainer when the next action is maintainer review, testing, or integration.

After merging, keep related issues current and release completed claims. If a PR is closed without merging, explain what remains and whether the claim is released. Your contribution becomes part of the game, and others can extend, repair, optimize, or replace it.
