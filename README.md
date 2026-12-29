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

## Verify

In a clone, after `bun install`, this command shows that the CLI starts. CI runs it on each pull
request and push with `scripts/check-docs.sh`, so a command here that stops working turns CI red.

```bash
bun run sync --help
```
