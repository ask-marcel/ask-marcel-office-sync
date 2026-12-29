# Install

The short way is on the front page: [Start in three steps](../README.md#start-in-three-steps). All pages are in
[this list](README.md).

## Requirements

- [Bun](https://bun.sh) 1.2 or newer
- [Node.js](https://nodejs.org) 20 or newer, for the sign-in program
- A Microsoft 365 account, and the sign-in command `ask-marcel-office-auth` of [ask-marcel-office-cli](https://github.com/ask-marcel/ask-marcel-office-cli) 3.1.0 or newer. Do not install `@ask-marcel/office-auth` from npm: that package is a placeholder that is not from this project. Run `ask-marcel-office-auth login` one time before the first run. When the sign-in lapsed, an `ask-marcel-office-sync` run that asks you questions (the picker) can open a browser where you sign in again. `ask-marcel-office-sync update`, `ask-marcel-office-sync get` and a run with `--yes` do not open a browser: they stop and tell you to run `ask-marcel-office-auth login`

## Install

Get ask-marcel-office-sync in one of three ways:

- **With the Ask Marcel skill.** The program of [ask-marcel](https://github.com/ask-marcel/ask-marcel) holds this tool and the sign-in, from its first release on. There is nothing else to install.
- **From a release.** The first line of [Start in three steps](../README.md#start-in-three-steps) installs the sign-in, the
  second this tool. The address there is always the one of the newest release.
- **From a clone of this repo**, to change the code. There, `bun run sync` replaces `ask-marcel-office-sync` in the
  commands of [Run](run.md#run), and `bun test` runs the suite:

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
