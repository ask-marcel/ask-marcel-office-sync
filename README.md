# ask-marcel-office-sync

Your Microsoft 365 as plain markdown files, for people and local agents.

A Bun CLI that mirrors Microsoft 365 content into a local `kb/` folder as markdown, so agents
running on this machine can read company knowledge without calling Microsoft Graph themselves.

The job is to keep what a reader can use and to leave out the rest: Outlook's link wrappers were a
third of one vault by weight, a notification's icons are named by machine ids nothing can read, and
a picture's words belong under the picture rather than in a file of their own. What lands in `kb/`
is what a reader, or an agent, can actually use.

It syncs **SharePoint document libraries**, your **Outlook mailbox** (one markdown file per
conversation, with its attachments and the SharePoint files it links to), your **Microsoft To Do
lists** (one markdown file per task), the **channels of the Teams you belong to** (one markdown
file per post, with its replies beneath it), the **people directory** (one markdown file per
colleague, plus the org chart), your **Outlook calendar** (one markdown file per event, with what
it carried beside it), the **OneNote notebooks** of your sites and your own (one markdown file
per page), the **lists of your SharePoint sites** (one markdown table per list), your
**Planner plans** (one markdown file per task under its bucket, plus the board as one table) and
your **Teams chats** (one markdown file for each chat and day, with the files and the pictures of
its messages beside it).

Graph access goes through [`@ask-marcel/office-read`](https://github.com/ask-marcel/ask-marcel-office-cli/tree/main/read)
1.2.1 (the library of `ask-marcel-office-cli` 3.3), used as a library, which owns paging and
document conversion. The PDF of a deck attached to a mail or a group post comes from
`@ask-marcel/office-write` 1.3.0. This project has not published these packages on npm, so the repo
holds their tarballs in `vendor/`, both the build of 2026-12-27 from
the commit `599ff6d2` of that repo, the tag `v3.3.0`. The sign-in is the program `ask-marcel-office-auth` of `ask-marcel-office-cli`. See
[docs/marcel-library-map.md](docs/marcel-library-map.md).

## Requirements

- [Bun](https://bun.sh) 1.2 or newer
- [Node.js](https://nodejs.org) 20 or newer, for the sign-in program
- A Microsoft 365 account, and the sign-in command `ask-marcel-office-auth` of [ask-marcel-office-cli](https://github.com/ask-marcel/ask-marcel-office-cli) 3.1.0 or newer. Do not install `@ask-marcel/office-auth` from npm: that package is a placeholder that is not from this project. Run `ask-marcel-office-auth login` one time before the first run. When the sign-in lapsed, an `ask-marcel-office-sync` run that asks you questions (the picker) can open a browser where you sign in again. `ask-marcel-office-sync update`, `ask-marcel-office-sync get` and a run with `--yes` do not open a browser: they stop and tell you to run `ask-marcel-office-auth login`

## Install

Get ask-marcel-office-sync in one of three ways:

- **With the Ask Marcel skill.** The program of [ask-marcel](https://github.com/ask-marcel/ask-marcel) holds this tool and the sign-in, from its first release on. There is nothing else to install.
- **From a release.** The first line installs the sign-in, the second this tool:

```bash
bun add --global ask-marcel-office-cli@3
bun add --global https://github.com/ask-marcel/ask-marcel-office-sync/releases/download/v0.6.0/ask-marcel-office-sync-0.6.0.tgz
ask-marcel-office-auth login
ask-marcel-office-sync --help
```

- **From a clone of this repo**, to change the code. There, `bun run sync` replaces `ask-marcel-office-sync` in the
  commands below, and `bun test` runs the suite:

```bash
git clone https://github.com/ask-marcel/ask-marcel-office-sync.git
cd ask-marcel-office-sync
bun install
bun run sync --help
```

The package `ask-marcel-decant` on npm is version 0.1.1 of 12 November 2026. It is older than this page:
do not use it. This tool is not on npm: `package.json` is marked `private`, because the libraries in `vendor/`
are not in a registry.

### Change from the version with the old name

Before the first run of `ask-marcel-office-sync` on a knowledge base that `decant` made:

1. Stop each scheduled job and script that starts `decant`, and wait for a run in progress to end.
2. Remove the old program: `bun remove -g ask-marcel-decant` (or `npm uninstall -g ask-marcel-decant`).
3. Start `ask-marcel-office-sync`. The first run that writes renames the settings `kb/.decant.json` to
   `kb/.sync-settings.json`. A dry run renames nothing: it reads the settings where they are.

Never use the two programs on one knowledge base. The first run leaves a small notice at `kb/.decant.json`, so a job
that you forgot stops: `decant update` ends with exit code 1, names this file, and copies nothing. (With
`--prune-older-than` it first writes that number into the notice, and then stops.) Its message proposes `--since`. Do
not do that: `decant` then runs, replaces the notice, and can write at the same time as the new program, because it
does not look at `kb/.sync.lock`. The notice does not stop its other commands, such as `prune`. So remove the old
program (step 2). When the first run was cut off just before it wrote the notice, the next run that writes does it.
Each such run writes the notice when it is not there, also in a knowledge base that `decant` never used. So leave
`kb/.decant.json` where it is: it is harmless.

## Development

[CHANGELOG.md](CHANGELOG.md) says what a caller has to change for each version. A change that a caller
can see adds its line there, under `Unreleased`.

This repo follows the atelier standard: Clean Architecture, TDD with hand-written fakes,
`Result<T, E>` at every IO boundary. See `CLAUDE.md`.

```bash
bun test                       # test suite, in a new random order on each run
bun run lint                   # fast rules, zero warnings allowed
bun run lint:strict            # adds the type-aware rules (pre-commit gate)
bun run typecheck              # tsc --noEmit
bun run coverage               # per-tier gate: 100% domain and use-cases, 80% elsewhere
bun run mutate                 # Stryker over everything, break threshold 90; hours, so nothing runs it by itself
bun run mutate:changed         # Stryker over what changed since your last push, each file held to 90
bash scripts/first-copy-random.sh # 3000 random first copies: nothing that was chosen gets lost
bash scripts/verify-commits.sh # every commit since origin/main typechecked and tested on its own
```

`bun test` runs the tests in a new random order each time, because `bunfig.toml` sets
`randomize = true`. A run that fails prints `--seed=<n>`. `bun test --seed=<n>` runs the tests again
in the same order.

Stryker breaks on the total of the files it mutates, so one weak file passes while the others carry
it. `mutate:changed` and `mutate:staged` follow the run with `scripts/check-mutation-files.ts`,
which reads the report the run just wrote and fails on any single file under the break.

CI tests only the changed lines, those of the pull request or of the pushed range, on every pull request
and push. `scripts/changed-lines.ts` finds them, and every fault that touches one is put in, also one
that starts or ends on an old line. `scripts/mutation-plan.ts` spreads the files over one to eight pieces
that run side by side. It counts the changed lines and the files: a piece first runs the tests near each
of its files. In each piece `scripts/mutate-lines.ts` stops Stryker after 25 minutes and holds each file
to the break with what was measured. The faults that did not fit in the time are named in the summary of
the job and are no failure. They are tried one of each file in turn, spread over the file, so a large
file never drops out as a whole. The check `gates` waits for all pieces and is red when one fails, is
cancelled or does not run.

The full sweep is never a commit gate and has no schedule: `.github/workflows/mutation.yml` runs only when
somebody starts it, in eight shards (`scripts/mutation-shard.ts` takes every eighth file of the scope), each
held to the break per file as well.

The pre-push hook runs `scripts/verify-commits.sh` over what is being pushed: each commit is checked
out alone in a detached worktree and has to typecheck and pass the suite there, since the pre-commit
hook only ever sees the working tree. A commit touching only prose (`*.md`, `.claude/`, `docs/`) is
skipped. A commit that is already on `origin/main` is left out, so a rebased branch builds only its own
commits. A clone with no `origin/main`, or a push to another remote, builds the whole range.

How GitHub protects `main` is kept as a file, `scripts/host-ruleset.json`: a pull request with the
`gates` check green, linear history, no force push, no deletion. `python3 scripts/check-host.py`
reads the repository on GitHub and names each setting that differs; it writes nothing.
`.github/workflows/branches.yml` runs it every morning, after `scripts/check-branches.sh`, which
fails on a branch left on GitHub after it landed or one more than a day old.
`.github/workflows/audit.yml` runs `bun audit --audit-level=high` every day, so a new advisory in a
dependency nobody touched turns a run red. So does a vendored standard under `.agents/skills/atelier/`
that is behind its own repository (`scripts/check-skill-pin.sh`). To bring it up to date, run
`bunx skills add vdelacou/atelier -p -s '*' -a claude-code codex --symlink`, read what changed, and
commit it with `skills-lock.json`.

Nobody presses merge. When `ci` passes on a pull request, `.github/workflows/land.yml` runs
`scripts/land-on-green.sh` from `main`: it waits for the other checks on the head, refuses a pull
request that is behind `main`, then lands it by rebase and deletes its branch. A draft, a pull
request from a fork, a Dependabot branch, and the repository variable `LAND_ON_GREEN=off` are left
alone: the weekly pull requests of Dependabot (`.github/dependabot.yml`) wait for the owner, who
merges each one by hand. A refusal is a
red `land` run under Actions; rebase onto `main` and push, and CI runs again and lands it. A merge
made this way starts no `ci` run on `main`, so the run on the pull request is the one that counts.

Lint holds every function to a complexity of 10 and every layer to the imports the dependency rule
allows: the domain imports no other layer, the use cases nothing beyond the domain and their own
layer, the presenter only the domain, infra neither the presenter nor the composition root, and no
production file reaches the test fakes, which themselves never wrap an adapter. It refuses a
`class`, an inline `type` import, a curried arrow other than a `createX` factory, a `try` in a use
case, `node:fs` in `src/` outside infra, the fakes and the tests, a `@ts-` comment and another tool's
ignore marker, and `toEqual([])` in a test, which passes on `[undefined]`; a comment disabling a rule
does nothing but get reported itself.
`eslint.config.test.ts` lints a violation of each gate through the real config, so a gate that
stops firing turns the suite red. Stryker runs the tests of `src/` only, which leaves those
fixtures out: they exercise the config, not a line of `src/`. For each fault that it puts in, it runs the tests
that reach the changed file first, and all others only when these pass (`scripts/run-mutant.sh`).

### Layout

```
src/
  domain/        pure logic: paths, front matter, conversion planning, delta diffing, state
  use-cases/     orchestration against ports; ports/ holds the port types
  infra/         adapters: the Graph library, the conversion child process, Bun filesystem,
                 Winston, stdin, stdout
  presenter/     pure renderers, handed to the use cases through a port
  composition/   option parsing, configuration, dependency wiring
  test-helpers/  hand-written fakes and builders
  main.ts        entry point, the one top-level catch
```

## Verify

In a clone, after `bun install`, this command shows that the CLI starts. CI runs it on each pull
request and push with `scripts/check-docs.sh`, so a command here that stops working turns CI red.

```bash
bun run sync --help
```
