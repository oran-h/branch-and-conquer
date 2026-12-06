# Project Governance

## Maintainer Model

Branch & Conquer (`oran-h/branch-and-conquer`) is an open-source project maintained by a single authorized maintainer: **@oran-h**.

The maintainer holds sole authority over:

- Final approval of pull requests into `main`
- Repository permissions, branch rulesets, security settings, and release controls
- Production releases, rollbacks, and policy exceptions
- Architectural direction and changes to contribution or governance policies

## Contribution Workflow

Anyone can participate in the project by:

- Reporting bugs and proposing improvements through GitHub Issues and Discussions
- Forking the repository and opening Pull Requests against `main`
- Reviewing open Pull Requests and providing constructive technical or gameplay feedback

External contributors do not receive direct write access to the main repository by default. All changes enter `main` through reviewed pull requests that satisfy automated verification and maintainer approval.

## Automation and AI Assistants

The repository may use automated CI/CD workflows, deterministic merge/release bots, and AI-assisted triage or review tools to keep turnaround fast and consistent.

- Automated triage and AI review assistants are **advisory only**: they may summarize diffs, highlight regressions, label issues, or suggest fixes, but they cannot approve pull requests, bypass required checks, modify permissions, or merge unapproved changes.
- Automated merge and release pipelines execute only after deterministic verification and explicit maintainer approval on the exact revision being integrated.

## Architectural Decisions

Significant architectural, simulation-contract, UI-system, or release-infrastructure decisions are documented in [`docs/decisions/`](docs/decisions) so contributors and reviewers share a transparent, versioned record of why choices were made.
