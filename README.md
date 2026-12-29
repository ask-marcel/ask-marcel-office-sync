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

## Re-running

Each run stores the cursor Graph gives it, so a second run reads only what changed: an unchanged
library converts nothing. State is written after every single file, so stopping a run mid-way
(Ctrl-C) loses at most the file in flight, and the next run picks up from the same place. ask-marcel-office-sync
converts a file that you rename or move in SharePoint again at its new path. The earlier files of
that file, the files of a deleted file and the earlier version of an edited file go to
`kb/_archive/<day of the run>/`.

**What a stopped run can leave.** Two things can go wrong when a run is stopped by force, or when the disk refuses a write, for
example because another program holds the file open. No later run repairs or names them:

- A note, or a file beside it, can stay although no item has it any more. This is so when the item is deleted, or gets another name,
  before the next run that works. Delete such a file by hand.
- A note can be missing. The run had moved the old one to `_archive/` to make room for the next one, and then the item was again as it
  was before. No run writes the note again until the item changes. You find it in `_archive/<day of the run>/`: move it back by hand.

This concerns the mailbox, the calendar, the people directory, chats, group inboxes, To Do, Teams channels, notebooks, lists and
Planner. A library of a site, a OneDrive and a Loop workspace save their list of work first, so the next run goes on with it.

If no source records a file and ask-marcel-office-sync cannot move it to `_archive/`, ask-marcel-office-sync writes its path and the
cause in `kb/.sync-aside.json`. For example, a program on Windows can hold the file of an item open
after you delete the item at the source. ask-marcel-office-sync also records a checksum of the text in the file. At
the start of each run, ask-marcel-office-sync tries again to move each file in that list, but only if its checksum
did not change. If the checksum changed, ask-marcel-office-sync removes the path from the list and does not move the
file, because a different file is at that path. A dry run does not move these files.

The section `## Could not be moved to the archive` of `kb/_sync-report.md` names each file that
stays in the list. It gives the cause and the day of the first failure, in the time zone of the kb.
If ask-marcel-office-sync cannot read a file when it writes the file in the list, the report tells you, and no run
moves that file. You must then move the file to `_archive/`.

A prune writes in the same list each file that it cannot delete, with `"action": "delete"`. At the
start of each run, ask-marcel-office-sync deletes such a file, but only if its checksum did not change. The report
says that the next run deletes the file.

If ask-marcel-office-sync cannot read `kb/.sync-aside.json`, it does not change the file. The section then names only
the files of that run, and ask-marcel-office-sync does not add them to the list. Repair or delete
`kb/.sync-aside.json`.

When an edit must go to the path of its earlier version, and that version does not move, ask-marcel-office-sync
does not write the edit. A write at that path replaces the earlier version. The source keeps the
earlier version and its record, and the report of the source names the item as failed. The next
run tries the item again, three runs in all. This applies to documents, To Do tasks and Teams
posts. When the edit goes to a new path, ask-marcel-office-sync writes the edit, and the earlier file goes into the
list.

Microsoft Graph can refuse an old cursor (HTTP 410). Then ask-marcel-office-sync reads the source again from the
start: a mail folder, a library or the calendar. For a library, ask-marcel-office-sync then moves to `_archive/` each
recorded document that is not in the new list. For the calendar, it asks first for each event that is not in
the new list (see above).

Graph can refuse to list the documents of a library, for example with an access error. Then the
`_sync-report.md` of the site names that library as failed, and ask-marcel-office-sync keeps its record and cursor.
The other libraries and sources continue, and the run ends with exit code 3. The next run tries that
library again. Only an expired sign-in stops the run.

You can copy or move the kb to a different folder, or open it through a different path. Each
`.sync-state.json` records the folder of the kb that wrote it. When ask-marcel-office-sync reads a state, it changes
the start of each recorded path to the current folder. A state from an earlier version does not
record the folder, so ask-marcel-office-sync finds the folder from the paths in the state.

ask-marcel-office-sync does not read, write or move a file outside the folder of the kb. An entry of
`kb/.sync-aside.json` that points outside this folder stays in the list, and the report names it.
Move that file to `_archive/` yourself, or remove the entry from the list.

A run that finds nothing new at the source changes no file in `kb/`, with two exceptions. The first
is the `.sync-cursor.json` beside each `.sync-state.json`. That file holds the time of the last run
and the delta cursors, which change on each run. The second is `kb/.last-update.json`, which each
`update` and each named run that gets to the end writes (see Run). A run in which you choose sources also writes
your choice in `kb/.chosen-sources.json` and takes it out again, so that file ends with the same words. Such a run writes no file in
`kb/_runs/`, but it can delete the `_runs/` folders older than `--keep-runs`. If the cursor file is lost or does not agree with the
state, the next run reads the source whole one time. For a library, ask-marcel-office-sync then also moves to
`_archive/` each recorded document that is not in the new list.

ask-marcel-office-sync writes a file only when its content changes. The `synced_at` line does not count, so
`synced_at` gives the time of the last real change. ask-marcel-office-sync writes each file beside its place and
then renames it over the old file. Thus a stopped run leaves no half file in the place of a file. When
the state of a source is so large that one save takes a moment, ask-marcel-office-sync saves it less often. If
such a run is killed, the next run reads the last items again, and the change file can give them two times. If
a run stops during a write, a file with a name that ends in `.~` and six characters can stay beside
the file. It can also lie in `_archive/`, with no file beside it. It can hold the
text of a mail. You can delete this file, and a prune deletes it when its last write was before
yesterday (see Prune old notes).

### A list that Microsoft gives in part

Microsoft gives a long list in pages. When it gives the same page two times, the rest of the list is not known. Nothing
is taken as deleted for that, the source says so in its report at each run, and the run ends with exit code 3. A mail
folder, a library, the calendar and a channel still bring what they gave, and the next run asks for the rest again.
The other lists (the messages of a chat, tasks, plans, lists of a site, conversations of a group) are refused as a whole, because
there a thing that is not in the list is a thing that is gone: its notes stay as they are until Microsoft gives
the full list.

### A record that cannot be read, or is damaged

`.sync-state.json` is the record of what was copied from a source. When it is there and cannot be read, for example
because another program has it open or you have no right to read it, ask-marcel-office-sync leaves the source as it is,
names the file and the reason, ends with exit code 3, and tries again in the next run. The same is true for its
`.sync-cursor.json`. When the `_agenda.jsonl` of the calendar cannot be read, the events are still updated, but the
agenda is not written over and is named as failed. When `kb/.sync-settings.json` cannot be read, or is
damaged (empty, cut off or not JSON), each command stops before it copies, moves or deletes anything, names the file and
ends with exit code 2. For a damaged one, put an earlier version back. If you
have none, delete it, and let the next run be `ask-marcel-office-sync update --since <day>` with each other choice that you
had made: `--timezone`, `--prune-older-than` with `--prune-skip` and `--prune-keep-folder`, `--todo-lists all`. Prune only
after it: without the file, a prune leaves out only what its own options name. A value of `pruneDays`, `pruneSkip` or
`pruneKeepFolders` that ask-marcel-office-sync does not know, for example a kind with a typing error, stops a run in the same
way, until you correct it or run `update --prune-older-than off`.
A `_sync-report.md` that cannot be read is not written over.

When the record is damaged (empty, or cut off), the next run that is not a dry run copies it to `_archive/<day of the run>/`, reads the
whole source again, and says so on the screen and in `kb/_sync-report.md`. A large source can need several runs for
that, as its first copy. Until then, a copy of each note that you wrote into goes to `_archive/` before the note is
written again. This does not hold for the pages that the tool draws itself, such as `_board.md` and `_index.md`: do not
keep words of your own in them. Five things are different after that:

- A note that a prune deleted can come back.
- A note of something that was deleted at the source since the last good run stays in `kb/`. Delete it yourself.
- A site gets the libraries, and a Team gets the channels, that have a folder in the copy. If one is missing, for example because it
  was renamed at the source, choose it again.
- What names a source is kept a second time, in its `.sync-cursor.json`. When both files say nothing any more, only the
  mailbox, the calendar and the people are known by their folder. The files of any other source stay, and each `update`
  names it and ends with exit code 3 until you choose the source again. If the source has another name in Microsoft 365
  now, choose it under that name and move the old folder out of the copy. When you choose a source again, its notes say
  if the folder is of this source. If they do not say it, or name another source, nothing is written into the folder, and
  the message says what to do.
- While the source is read again, a note that only changed at the source can be taken for one that you wrote into. Then
  `_archive/` has one copy more than it needs. A note that Microsoft 365 refuses for days can be written later
  without such a copy.

`kb/` is generated content and is gitignored.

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
