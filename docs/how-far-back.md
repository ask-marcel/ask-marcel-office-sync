# How far back it reads

The front page is the [README](../README.md), and all pages are in [this list](README.md).

### How far back

The first run that has something to sync asks how far back to reach: a day such as `2025-01-01`, a
number of days such as `7`, or `all`. The answer is kept in `kb/.sync-settings.json`, and every later run
reaches back to the same day without asking, `update` included. A number of days is kept as the
number, not as a day (see A window that moves). From that day on, ask-marcel-office-sync syncs mail, group inboxes, Teams posts,
Teams chats, the calendar, library files and OneNote pages, each by its own date: a message by the
day it arrived, a chat message by the day it was written, a group thread by its last post, a post or
a page by its last change, a file by its last
edit, an event by the day it starts (a recurring series is kept whatever day it began, since it may
be running still). To Do lists, Planner plans, SharePoint lists and the people directory always
come whole: they say how things stand now, and a board missing its old open tasks would mislead.
ask-marcel-office-sync finds these dates in UTC, and the dates of calendar events in the zone of the knowledge base
(see [Time zone](run.md#time-zone)).

To move the day, run once with `--since`, which keeps the new day for every run after it:

```bash
ask-marcel-office-sync update --since 2024-06-01
```

Moving the day earlier fetches what the narrower reach left out, on each source's next run: a source
that keeps a cursor reads it out first, so nothing deleted since the last run goes unnoticed, then
reads the source again once (the mailbox and a Teams channel from the new day, the other sources
whole) and writes only what it had left out. Moving the day later deletes
nothing: what is already in `kb/` stays. `update` and a run that names a source by flag never ask;
with no day kept yet, they reach everything. Clearing `kb/` clears the day with it, and the next run
asks again. A day that cannot be read, mistyped by hand in `kb/.sync-settings.json`, stops the run rather
than syncing everything; `--since` sets it again.

#### A window that moves

To reach back a number of days from the day of each run, run once with `--since-days`:

```bash
ask-marcel-office-sync update --since-days 7
```

ask-marcel-office-sync keeps the number (`"sinceDays": 7` in `kb/.sync-settings.json`), not the day. Each later run starts
its window that number of days before its own day, counted in the zone of the knowledge base (see
Time zone). Thus a run on 17 November with `7` reaches from 10 November, and a run on 20 November
reaches from 13 November. `0` reaches from the day of the run. The number must be a whole number
from 0 to 36500. Each other value stops the run with exit code 2.

- A later `--since <day|all>` replaces the kept number, and a later `--since-days` replaces a kept
  day.
- One run cannot have `--since` and `--since-days` together. The run stops with exit code 2.
- A dry run uses the window and keeps nothing.
- When the window moves forward, ask-marcel-office-sync deletes nothing. What is already in `kb/` stays until a
  prune deletes it (see [Prune old notes](prune.md#prune-old-notes)).
- A `kb/.sync-settings.json` written before this option, with a day or `all`, stays valid.

For the mailbox and for Teams channels, ask-marcel-office-sync sends the day to Microsoft Graph. Thus a first run
reads only the mail and the posts from that day on, and a first run with the day of today is short.
For the other sources, ask-marcel-office-sync reads the full list from Graph and then applies the day.

Graph returns a maximum of 5,000 messages for a mail folder that is read from a day. ask-marcel-office-sync counts
the messages that each such folder returns. Before a folder gets to that limit (at 4,000 messages),
ask-marcel-office-sync reads that folder whole one time. Thus no mail is lost.

A mail folder that is read from a day has one limit. If you change the flag or the category of a
message that arrived before the day, it is possible that Graph does not report the change. The note
of that thread then keeps the earlier mark until ask-marcel-office-sync writes the thread again.

A run that stops can leave a queue of library files for the next run. If the next run has a later
day, ask-marcel-office-sync removes from that queue each file that is not in `kb/` and that was last edited before
the day. A return to the earlier day reads the library whole, and these files then come back.
