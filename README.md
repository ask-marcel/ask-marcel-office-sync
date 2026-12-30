# ask-marcel-office-sync

**Your Microsoft 365 as Markdown files, on your computer.** Mail, Teams, calendar, tasks and documents
become plain text files in one folder. You can search them, keep them, and let an AI agent read them.

![ask-marcel-office-sync: your Microsoft 365 as Markdown files, on your computer. A green Marcel with a moustache and a page.](docs/preview.png)

[Website](https://www.ask-marcel.com) · [Install](#start-in-three-steps) · [Guide](docs/README.md) · [All options](docs/run.md#options) · [Changelog](CHANGELOG.md)

You run one command and get a folder that any program can open. An invented example:

```text
kb/
  Mailbox/threads/2026-01-05-ca0df2c95a-budget-for-the-spring-launch/
    budget-for-the-spring-launch.md       the whole conversation, with its attachments beside it
  Calendar/2026-01-06/Budget review.md    when, where, who, and what it is about
  Teams/Spring launch/General/            each post with its replies
  To Do/Tasks/_index.md                   the open tasks, by day
  SharePoint sites/Marketing/Documents/
    Roadmap.pptx.md                       the text of the slides
    Roadmap.pptx.pdf                      the slides
```

An AI agent on your computer can read this folder, with no Microsoft 365 sign-in of its own.

This is a tool for developers and for people who like a terminal. Do you want a teammate who does your
office work with you? Go to [Ask Marcel](https://github.com/ask-marcel/ask-marcel): this tool is
already in it.

## Start in three steps

You need [Bun](https://bun.sh) 1.2 or newer, [Node.js](https://nodejs.org) 20 or newer, a Microsoft 365
account, and a browser on a screen. Ask your IT team first: some companies block this sign-in.

**1. Install the sign-in and this tool.**

```bash
bun add --global ask-marcel-office-cli@3
bun add --global https://github.com/ask-marcel/ask-marcel-office-sync/releases/download/v0.8.1/ask-marcel-office-sync-0.8.1.tgz
```

**2. Sign in.** A browser opens on the normal Microsoft page.

```bash
ask-marcel-office-auth login
```

**3. Copy your mail and your calendar, from 7 days ago on.** The files go in the folder `kb`, below the
folder where you are.

```bash
ask-marcel-office-sync --mailbox --calendar --since-days 7
```

Later, `ask-marcel-office-sync update` brings what is new. To choose sites, teams and chats from a list,
run `ask-marcel-office-sync` alone.
One time a day, `update` also [names the new teams, sites and plans](docs/run.md#new-sources-that-are-not-copied) that
you can open and do not copy yet.

**No sign-in yet?** Try it with one file of yours. It prints the path of the new Markdown file:

```bash
ask-marcel-office-sync get ./report.docx
```

> [!WARNING]
> Install only from the lines above. This tool is not on npm.
> Do not install `ask-marcel-decant` from npm: it was the old name of this tool, and we do not publish it any more.
> Do not install `@ask-marcel/office-auth` from npm: it is not from this project.

## What it copies

| Source | What you get |
|---|---|
| [Outlook mail and group inboxes](docs/notes-mail.md) | One file for each conversation, with its attachments |
| [Calendar and people](docs/notes-calendar-people.md) | One file for each event and each colleague |
| [Teams](docs/notes-teams.md) | One file for each post, and one for each chat and day |
| [To Do and Planner](docs/notes-tasks.md) | One file for each task |
| [SharePoint, OneDrive and Loop](docs/kb-folder.md) | The text of each document, and the original of most kinds |
| [OneNote and SharePoint lists](docs/notes-onenote-lists.md) | One file for each page, one table for each list |

## What it never does

- **It never sends, changes or deletes something in your Microsoft 365.** One exception: to make a PDF of
  slides that came with a mail or a group post, it puts a copy in your OneDrive, then tries to remove it. If that fails, the
  copy stays in the folder `.ask-marcel-temp`.
- **It sends us nothing.** We have no server. An AI agent that reads the folder sends what it reads to its
  own company.

Did you write in a note? Before the tool writes it again, it puts your version in the folder `_archive`. The
new note does not have your words, so keep your remarks in a file of your own.

**The folder is a copy of your mail and files, with no password and no encryption.** Do not put it in a
folder that other people can open.

## Guide

- [Run it, and keep it up to date](docs/run.md): choose sources, options, exit codes, time zone, settings, a copy in git
- [How far back it reads](docs/how-far-back.md) and [delete old notes](docs/prune.md)
- [Get one file or one conversation](docs/get-one-item.md)
- [The folder that it makes](docs/kb-folder.md): each kind of file, pictures, and what did not make it in
- [Re-running](docs/re-running.md): what changes, what a stopped run can leave, a damaged record
- [Install from the source, or change from the old name `decant`](docs/install.md)
- [All pages](docs/README.md) · [Contribute](CONTRIBUTING.md) · [Report a security problem](SECURITY.md) in private

It reads Microsoft 365 through the libraries of
[ask-marcel-office-cli](https://github.com/ask-marcel/ask-marcel-office-cli) 3.3, both the build of
2026-12-30, which are in `vendor/`.

## Verify

In a clone, after `bun install`, this command shows that the tool starts. CI runs it on each change.

```bash
bun run sync --help
```

## The Ask Marcel family

| Repository | For whom | What it is |
|---|---|---|
| [ask-marcel](https://github.com/ask-marcel/ask-marcel) | Everybody: start here | The teammate who prepares your Microsoft 365 work |
| [ask-marcel-office-cli](https://github.com/ask-marcel/ask-marcel-office-cli) | Developers of AI agents | Microsoft 365 on the command line, for AI agents |
| **ask-marcel-office-sync** | Developers, power users | Your Microsoft 365 as Markdown files, on your computer |
| [ask-marcel-landing-page](https://github.com/ask-marcel/ask-marcel-landing-page) | Contributors | The website [www.ask-marcel.com](https://www.ask-marcel.com) |

## License

[MIT](LICENSE)
