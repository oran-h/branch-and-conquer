# Getting started

Your first goal is to run and play the game, understand the relevant systems, and choose a contribution you can explain and validate. The project is open-ended: new files, systems, and architectural changes are welcome. [CONTRIBUTING](../CONTRIBUTING.md) is the authoritative workflow for issues, claims, PRs, and reviews.

## Run your working copy

Clone the [repository](https://github.com/oran-h/branch-and-conquer) and open it in your AI coding agent or editor. Use Node.js 24 and pnpm 11.25.0. With nvm, `nvm install` and `nvm use` select `.nvmrc`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open Vite's local URL. Development needs no cloud account, credentials, or database. Use the Field manual for controls. Observe harvesting, production, movement, combat, and a match outcome before proposing changes.

Run `pnpm check` to establish a baseline. Read [the architecture](architecture.md), [the source map](collaboration.md), and [the testing guide](testing.md) as needed for your work.

## Join the shared development

Report every bug or improvement idea through [GitHub issues](https://github.com/oran-h/branch-and-conquer/issues/new/choose); search first to avoid duplicates. You can suggest work without implementing it. Before coding, check ownership, assign yourself to available work, and comment with your scope, completion criteria, and validation plan. Refresh for competing claims. Keep one active implementation at a time; you may claim another once its PR is tested and ready for review, while remaining responsible for earlier feedback. Follow [the contribution workflow](../CONTRIBUTING.md#1-claim-and-coordinate) for shared work, assignment problems, and releasing a claim. No coordinator bot is required.

[Development directions](backlog.md) offers ideas, not limits. Use your agent to investigate and implement, then review its output and validate the result. Explain important decisions and how the change interacts with other contributors' work.

Open a PR linked to the issue. Maintainers review periodically and either merge a ready contribution or request fixes. Update the same PR and reply to feedback, as described in [review and integration](../CONTRIBUTING.md#5-review-and-integrate).

## Common setup problems

| Problem                                       | What to check                                                                                                                |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `pnpm` is not found                           | Install `npm install --global pnpm@11.25.0`, then reopen the terminal if necessary.                                          |
| Unsupported Node version                      | Use Node 24, matching `.nvmrc`.                                                                                              |
| Port occupied                                 | Development tests use 5173; production checks use 4173. Stop an old server or use its matching working copy.                 |
| Chromium missing                              | Run `pnpm exec playwright install chromium`; on Linux add `--with-deps`.                                                     |
| Lockfile rejected                             | Confirm the branch and pnpm version; discuss intentional dependency changes rather than discarding the lockfile.             |
| Baseline check fails                          | Reproduce on current `main`, record the command and error, and open an issue.                                                |
| `format:check` fails on every file on Windows | A checkout made before #815 still has CRLF files; [refresh its line endings](#refresh-line-endings-in-an-existing-checkout). |

## Refresh line endings in an existing checkout

`.gitattributes` checks out every text file with LF on every OS (#815), so Prettier's LF check passes with the default Windows setting `core.autocrlf=true`. A clone made before that change keeps its CRLF files until they are checked out again. First commit or stash your work, so `git status` is clean, then run:

```sh
git add --renormalize .   # should stage nothing: the repository already stores LF
git rm -r --cached --quiet .
git reset --hard
```

`git ls-files --eol` then shows `w/lf` for text files, and `pnpm format:check` passes. A fresh clone needs none of this.
