# Run it, and keep it up to date

The front page is the [README](../README.md), and all pages are in [this list](README.md).

## Run

```bash
ask-marcel-office-sync
```

Lists what you can read, grouped by what it is: the SharePoint sites, the Loop workspaces, your
OneDrive, the inboxes of the Microsoft 365 groups you belong to, your Microsoft To Do lists, the
Teams you are a member of, the OneNote notebooks of those sites and your own, the lists of those
sites, and the Planner plans of the groups you belong to. Each is marked with when it last synced
and how much it holds. Pick a
number and one or more libraries (or, for a Team, one or more channels), press `m` for your
mailbox, `c` for your calendar, `p` for the people directory or `h` for your Teams chats, and it
syncs.

Your Loop workspaces are on that list too, shown as `Loop - <workspace>`. A workspace keeps its
pages in a container no site listing returns, so they are found through the `.pod` manifest each one
carries; from there a workspace is synced exactly like a site, and `update` refreshes it with the
rest. A workspace nobody has opened may be missing from the index for a while: sync it by container
id with `--site-id` when that happens. ask-marcel-office-sync reads a maximum of 5000 manifests. If the index has
more, ask-marcel-office-sync shows the workspaces that it found and writes the warn line `workspaces.truncated` to
the log (set `KB_LOG_LEVEL=warn` to see it on standard error).

When Microsoft 365 refuses a place while the sites are listed, the screen says it. The library of a team, a
group or a private channel of yours is asked for again by the next `update`. After three days with a
refusal that lasts, ask-marcel-office-sync asks one time a day. A place that is locked, or that you know only from a shared
or recently used file, is named one time and not asked for again: give its address with `--site-url` if you can open
it. `--refresh` names all of them again. It is possible that such a place is in the list by another way.
A subsite that Microsoft 365 refuses is not named when its parent site is in the list.

Several sites can be taken at once: `1,3` for those two, or `all` for every source on the list. `all`
also takes your mailbox, your calendar and your Teams chats, after the
numbered sources. It does not take the people directory, because that costs one call for each person:
press `p` for it (see [What a people sync writes](notes-calendar-people.md#what-a-people-sync-writes)). Taking
more than one site takes every library in each without asking, since the point of choosing them
together is not being asked once per site. Each site is summarised as it finishes.

To sync groups of sources without the picker, give a flag for each group. You can give many flags in
one command, and ask-marcel-office-sync syncs all of them in one run:

```bash
ask-marcel-office-sync --since 2026-11-12 --teams all --sites all --mailbox --calendar
```

`--sites all` takes every SharePoint site with all its libraries. It does not take the Loop
workspaces or your OneDrive: use `--loop all` and `--onedrive` for them. A Team takes all its
channels. If two flags name the same source, ask-marcel-office-sync syncs it one time.

ask-marcel-office-sync gets the list of each group before it syncs a source. The sources sync in the order of the
picker, and the mailbox, the calendar, the people directory and the Teams chats sync last. If Microsoft 365 refuses a
list or a source, the run names it as failed and goes on with the others, as with `all` at the picker. It ends
with exit code 3, and each `update` asks again for what is missing, but not for the people directory. A sign-in that ended, a full disk, or a refusal of
the only source that you chose stops the run. A team, a group, a list, a notebook, a site or a plan that is on no list
under the name that you gave stops it too, before any source is copied: give the same command again with the right name.

To refresh everything already synced, without being asked anything. Only the people directory is left
out until you name it (see [What a people sync writes](notes-calendar-people.md#what-a-people-sync-writes)):

```bash
ask-marcel-office-sync update
```

That form is safe to schedule: it never opens a browser, also in a terminal. A lapsed sign-in ends
the run with exit code 1 and a message that tells you to run `ask-marcel-office-auth login`, instead
of waiting for input. `ask-marcel-office-sync get` and a run with `--yes` do the same. Any other source that fails is named as it fails, listed
in `kb/_sync-report.md` under the ones to try again, and passed over, so the sources after it are
still refreshed.

The exit code tells a script how the run ended:

| Code | Meaning |
|---|---|
| 0 | The run finished, and no item failed. |
| 3 | The run finished, and one or more items failed, or something that you chose is not in the copy yet. `kb/_sync-report.md` names them. Also when `problems.jsonl` could not be written: `problems.unwritten` is then in the logs. |
| 1 | The run stopped before the end, for example because the sign-in lapsed. |
| 2 | ask-marcel-office-sync did not accept the options. |
| 4 | Another ask-marcel-office-sync process uses the same knowledge base. ask-marcel-office-sync did nothing. |

`ask-marcel-office-sync prune` uses the same codes: 3 when a file stays (it is in `kb/.sync-aside.json`).

A script that copies the knowledge base after each run (a backup, or a commit to git) can continue
after 0 and after 3.

When you choose sources, ask-marcel-office-sync writes your choice in `kb/.chosen-sources.json` before it reads
anything. If Microsoft 365 refuses one source, library, channel or list, the others are still copied. Each later
`update` goes on with what is missing, also after a run that stopped or was killed. Until all is there, each run
prints `the first copy is not complete: ` with the names, and ends with exit code 3. An update of some kinds only does
this too, for example `update --only mailbox` while a team is missing. Only an expired sign-in or a full
disk stops the run, or a refusal of the only source that you chose. The form of the file, and what happens with
a source that you have no access to, are in [docs/chosen-sources-file.md](chosen-sources-file.md).

Only one ask-marcel-office-sync process at a time writes to one knowledge base. Each run that writes (`update`, a
named run, a sync from the picker, `get`, `prune`) makes the file `kb/.sync.lock` at its start. The file
holds the process id, the start time and the command. The run deletes the file at its end, also
after an error. A second run on the same knowledge base stops at once with exit code 4. Its message
gives the process id, the command and the start time of the first run. A dry run makes no lock
file and is not stopped by one. This is also so for `leave-out`, which writes only its own list and has a lock of its own, `kb/.left-out.lock`. If the process in the file does not run any more (for example, the
computer stopped), the next run takes the lock. It does this also when another program has that process
id now: the file holds the start of the process too, and the run compares it. It compares only on the same
computer and in the same container (`where` in the file: a short code, not the name of the computer). When
that computer does not tell when a process started, the lock stays. To remove a lock by hand, make sure that
no ask-marcel-office-sync process runs, then delete `kb/.sync.lock`. When the disk is full, no lock can be made: the run
stops with exit code 4 and says so, and leaves no lock file with no text. A lock file with no text that something else left, for
example a computer that stopped, holds the store for one minute.

**A container or a second computer that shares the folder of the knowledge base** cannot see the process of
the other one. So a run changes the time of `kb/.sync.lock` each 15 seconds while it works. When a run finds a
lock from another place, it looks at this time for up to 5 minutes. When the time changes, the other run works,
and this one stops with exit code 4. When the time stands still, the other run is gone, and this one takes the
lock and goes on. It compares no clocks. This is also so for a container that starts again after a crash. A
computer that sleeps in the middle of a run looks gone too. When it wakes up and another run took its lock, it
writes nothing more and stops with exit code 4. All that it saved stays, and a later run goes on from there.
The folder must let a run change the time of a file. On a disk that refuses this, a run that works looks gone after 5
minutes, and it stops when a run from another place takes the lock.

### An update that nobody watches ends by itself

An `update` that does not run in a terminal ends by itself after 29 minutes, with its report. Ask Marcel stops a full update after 34. When your
own program stops it earlier, give it a limit that is 4 minutes shorter than yours with `--time-limit <minutes>`. `--time-limit 0` is no limit.
In a terminal there is no limit when you give none.

```bash
ask-marcel-office-sync update --time-limit 8
```

- The mailbox is read first. It begins no new conversation after half of the time, and stops after 60 percent of it. Thus the calendar, the
  chats and the files get their turn in each run. With `--only mailbox` it has 90 percent of the time.
- **Each run works on at least one conversation while something waits.** When the queue holds one, the look into the folders takes at most 40
  percent of the time for mail. A thread of a group inbox has the same rule.
- **The Inbox and Sent Items are read before all other folders in each run**, in each language. When they are very full, each may use a quarter
  of the time for the folders first, so the others get further too. With time left at the end, they go on. When Microsoft 365 does not say
  which folders they are, for example because they are empty, the folders are read in the order that Microsoft 365 gives.
- One conversation gets 30 percent of the time at most (see [A conversation that takes too long](notes-mail.md#a-conversation-that-takes-too-long)).
- A first copy, or one with an earlier `--since`, can have more folders and new conversations than one run can list. The run keeps the place where
  it was, in the middle of a folder too, and the next one goes on from there.
- **A very long list of a library, a group or a team must fit in the time of one run.** Only mail keeps its place in a list. Files and threads
  that were read stay, but a list that was not read to its end starts again in the next run. Then the source never comes in, and the sources
  after it get no time. `kb/_sync-report.md` names it with `its time in this run was over`. Run the update one time in a terminal, or with a
  longer limit.
- What is not read stays queued. The next run goes on there. `kb/_sync-report.md` names each source, and how much waits.
- A run with something that waits ends with code 3.
- After its last source, the run writes its report. The look for new sources is skipped when 90 percent of the time is used, and a later update
  does it. A `prune` after the update has no limit.
- A run of a first copy without `update` has no limit.

An agent can start an update before each question, and use `--max-age` to prevent too many updates:

```bash
ask-marcel-office-sync update --max-age 60
```

If the last update started less than 60 minutes before, ask-marcel-office-sync does nothing and ends with code 0. It
does not connect to Microsoft 365 and does not change `kb/_sync-report.md`. Each update that gets to
the end writes its start time in `kb/.last-update.json`, also an update with failed items (code 3)
and an update with no `--max-age`. A stopped update and a dry run do not write it. Thus a scheduled
`update` early in the day lets the checks of the agent find a recent update. If
`kb/.last-update.json` is missing, cannot be read, or gives a time after the time of the machine,
the update runs.

A named run (for example `ask-marcel-office-sync --mailbox`) that gets to the end writes its start time in the
field `last_run` of `kb/.last-update.json`, and keeps the field `at` of the last update. `--max-age`
reads only `at`. Thus a named run does not make a later update skip the other sources.

When the last run copied notes because somebody may have written in them, the file has one more field, with the number of these
notes and the folders of their copies:

```json
"changed_notes": { "count": 2, "folders": ["_archive/2026-12-27"] }
```

The field is of the run in `last_run`, and it is not there when there was no such note. It counts each note that was not as the run
before had recorded it, and each note that a repair wrote again and copied before. It also counts such a note of an earlier run
that did not name it, for example because the disk refused the last save of its source. It does not count the pages of the
whole copy, such as `kb/_sync-report.md`, and not the notes that were copied because no record knows them, as in the first
update from an older version.

To update some of the sources more often than the others, name their kinds:

```bash
ask-marcel-office-sync update --only mailbox,chats,team
ask-marcel-office-sync update --skip lists,plan
```

`--only` syncs only these kinds, and `--skip` leaves these kinds out. The kinds are `site` (also a
Loop workspace and a OneDrive), `mailbox`, `group`, `todo`, `team`, `people`, `calendar`, `notebook`,
`lists`, `plan` and `chats`. A kind that the knowledge base does not hold is passed over with no
message. Such an update is not a full update: it writes only `last_run`, as a named run does, and
never moves `at`. An update takes the people directory only when you name it, with `--only people` or
with `--people` (see [What a people sync writes](notes-calendar-people.md#what-a-people-sync-writes)). `--skip people` stays valid. With `--max-age` it does nothing when the last **full** update is recent. It runs
each time when the last full update is older, also when the last update of the same kinds is recent.

### New sources that are not copied

`update` copies only the sources that `kb/` holds. After the copy, as a rule one time in 24 hours, it also looks
at what is new for you in Microsoft 365: a team, a group inbox, a site, a plan and a
notebook. **It copies nothing of them.** It names them:

- stdout gets the line `new sources: <number>`. Find it by its start. With no new source, there is no line.
- `kb/.new-sources.json` names each one, with the options that copy it. It is described in
  [new-sources-file.md](new-sources-file.md).
- The `kb/_sync-report.md` of the next run gets the section `## New, not copied`, with one line for each. A team and
  its site are one line. A new team whose site is not known yet is named as waiting.

A new channel of a team that you copy, and a new library of a site that you copy, come in by themselves with the next
update. The report names them one time, in the section `## New in what you copy`. What you left out stays out,
also when it was made after the last look.

The first look calls nothing new, because you left out some sources on purpose. The report then gives
only the number of sources that are not copied, until the next look. A source leaves the list when you chose it, when
`kb/` holds it, or when you cannot open it any more.

An update with `--only` or `--skip`, a dry run, a named run and a run that stops do not look. A list that
Microsoft 365 refuses keeps its earlier answer, and does not change the exit code.

While Microsoft 365 answers, another run can start: the look holds `kb/` only to write. It ends after 3 minutes
at most, also when Microsoft 365 does not answer, and the next one is then 6 hours later. When another run holds `kb/` at the end
of the look, the update waits for it up to 50 seconds.

The sites come from the search index of Microsoft 365, so a new site that is open to everybody in the company is
named too. The look does not find the site of a private channel, a Loop workspace or a SharePoint list.

### What changed in each run

Each run that changes one item or more writes `kb/_runs/<stamp>/changes.jsonl`: one JSON line for
each item that the run added, changed, moved or removed. `<stamp>` is the start time of the run in
UTC with each `:` changed to `-`, for example `2026-11-17T09-00-02.123Z`, so the folders sort by
time. After the file, ask-marcel-office-sync prints its path on stdout on a line of its own:

```text
changes: /data/kb/_runs/2026-11-17T09-00-02.123Z/changes.jsonl
```

ask-marcel-office-sync writes each row before it saves the state of the item. Thus a run that stops, or that you
kill, keeps the rows of what it wrote, and the next run can give a row again. A run got to the end
if `last_run` in `kb/.last-update.json` is equal to the `run` field of its rows.

A run with no change and a dry run write no file and print no line. ask-marcel-office-sync deletes the `_runs/`
folders that are more than 7 days old at the end of each run. `--keep-runs <days>` changes this
number. The mailbox, the group inboxes, the Teams channels, the Teams chats, the calendar, the To Do
lists, the Planner plans, the files of the libraries (SharePoint sites, OneDrive, Loop workspaces),
the pages of the OneNote notebooks, the SharePoint lists and the people directory give rows. The
fields, their values and the rule of the stamp are in [docs/change-file.md](change-file.md).

Each run that could not get one item or more also writes `kb/_runs/<stamp>/problems.jsonl`, in
the same folder: one JSON line for each item that failed, that failed 3 times, or that you cannot
open at the source (`no-access`). The line of a file from a Teams chat or a mail gives the id of
the message and the link of the file. The line of a full Teams chat or channel gives its id, because
two chats can have the same name. Thus a program can list the files that you
cannot open, and you can ask their owners for access. After the `changes:` line, ask-marcel-office-sync prints the
path of the file on a line of its own:

```text
problems: /data/kb/_runs/2026-11-17T09-00-02.123Z/problems.jsonl
```

A run with no problem and a dry run write no file and print no line. A run that stops writes the
problems of the sources that ran before it stopped. The same `--keep-runs` rule deletes the file.
The text of the `_sync-report.md` files stays the same. The fields and their values are in
[docs/problems-file.md](problems-file.md).

Each run also prints how long each source took, one line for each source, before the `changes:` line:

```text
seconds: 74.3 mailbox Mailbox
seconds: 12.0 people People
```

A line gives the seconds, the kind of source and its name. A source that failed has no name on its
line. A source that fails before its sync starts, for example a team whose channels ask-marcel-office-sync cannot
list, gets no line. The time to list the sources before the first one is in no line.
A run that read all Planner tasks for the day gives one more line after these, which starts with `cards:` (see What a
Planner sync writes).

While a run goes on, it prints a line for each start of a source, for each wait of more than ten seconds, for the
first wait of a source that is too long to make, and for each source that had to stop. A source that works for long
gives a line each five minutes, with how much of what it counts now is done. Each line gives the time, in UTC, and
the kind of source. It gives no name, no address and no content, so a log shows where a long run stands:

```text
start: 2026-11-17T09:00:04.512Z chats
wait: 2026-11-17T09:01:10.007Z chats 60 s, Microsoft is busy or does not answer
still: 2026-11-17T09:05:04.530Z chats 214/6900
still: 2026-11-17T09:06:02.118Z mailbox 3/40, reading message 37 of 275
busy: 2026-11-17T09:12:03.418Z chats, Microsoft asks for a wait of 3600 s, too long for this run
stop: 2026-11-17T09:12:41.930Z chats, Microsoft was busy or silent for too long
stop: 2026-11-17T09:14:24.004Z mailbox, its time in this run was over, at 3/40, reading message 98 of 275
```


The first run after an upgrade from a version with no ids in the notes of the calendar, To Do and
Planner writes each of these notes again, to add the ids. This run gives no row for these notes.
To do this, the calendar reads each event of `kb/Calendar/` one time.

The mailbox gives a row for each thread that changed: a new or removed message, a flag, a category,
an importance, a read, or an edited draft. It also gives a row for each mail that moved to a
different folder, with the `Message-ID` of the mail as its key. `ask-marcel-office-sync get "<key>"` writes the
thread of that mail. A group inbox gives the same thread rows, with the id of the group, and with no
folder. The Teams chats give a row for each note of a chat and a day: a new message, an edited
message, or a deleted message. A Teams channel gives a row for each post: a new reply, an edited
message, a deleted reply, or a deleted post.

### Time zone

ask-marcel-office-sync uses one time zone for each knowledge base. The zone sets these values:

- the day folder of a mail thread
- the time of each message in a thread note
- the start and the end of a calendar event
- the completed day of a task, when Microsoft 365 gives it with a time
- the day folder of a Teams post
- the days on each `_index.md` page.

ask-marcel-office-sync keeps the zone in `kb/.sync-settings.json`, together with the day from How far back. Each later run
uses the kept zone, also on a machine in a different zone. With no zone kept, a run uses the zone of
the machine. Thread notes and calendar notes give the zone in their `timezone:` line.

When the file has a zone that the machine does not know, for example a name with a typing error, the run does not
stop. It uses the zone of the machine and prints one line on stdout that starts with `warning: `, with the wrong
value and the zone that it uses. A sync that writes then keeps the zone of the machine in the file, so the line comes one
time. A dry run, `prune` and `get` do not keep it, so there the line comes each time.
`ask-marcel-office-sync get` gives the line in its log on stderr.

The chats keep the zone that they were filed in. When the machine does not know that zone, the chats stop before
ask-marcel-office-sync reads or files one of them: in another zone, a message could stand in two notes or in none. The
message names the zone, `kb/_sync-report.md` and the problem file name the chats as failed, and an update goes on with the
other sources and ends with exit code 3. Run ask-marcel-office-sync on a machine that knows the zone, or install a newer
version. The chats then go on from where they were. A prune in the same run still deletes the old chat notes.

Chats of version 0.3.0 or older do not keep the name of their zone, so they cannot stop. Run this version one time on a
machine that knows the zone, before you use the folder on another machine.

To change the zone, run one time with `--timezone`. ask-marcel-office-sync keeps the new zone for all later runs:

```bash
ask-marcel-office-sync update --timezone Asia/Shanghai
```

A dry run keeps nothing. After the change, each mail, event, post and chat message stays in one current note:

- A thread folder that is already in `kb/` does not move.
- The note of an event or of a Teams post moves to the folder of its new day when the event or the post
  changes.
- The day notes of a chat stay as they are. The new zone starts on the day after the last day note of the
  chat. Near that day, a note can hold a message of the day beside it. The heading of that message gives
  its day and its hour.

When the old zone cannot be written down with the chats, the run stops before it writes anything. Run the
same command again.

### Options

You can give many source flags in one command. ask-marcel-office-sync syncs all the sources that they name.

A flag that names one source (`--team`, `--chat`, `--plan` and the others with a name, an id or an address)
takes one name. For two teams, run the command one time for each, and each later `update` syncs both. For every
team, give `--teams all`. A command that gives such a flag, or a setting such as `--since`, more than once does
nothing and ends with exit code 2, and so does one with both `--site-id` and `--site-url`.

A site that you name alone (`--site-id` or `--site-url`, with no `--drive-id`) is asked about: you choose its
libraries. With `--yes`, or beside another source, ask-marcel-office-sync takes all of them and asks nothing.

| Option | Meaning |
|---|---|
| `--site-id <id>` | Sync this site without showing the picker |
| `--site-url <url>` | Sync the site at this address, for sites the search index does not list |
| `--drive-id <id>` | Sync only this library; repeat for several |
| `--mailbox` | Sync your Outlook mailbox without showing the picker |
| `--people` | Sync the people directory, everyone in your Teams, without the picker: one call for each person. With `update`: refresh it too |
| `--calendar` | Sync your Outlook calendar without showing the picker |
| `--group-id <id>` | Sync one group inbox without the picker, by its id or its address |
| `--todo-list <name>` | Sync one To Do list without the picker, by its name or its id |
| `--team <name>` | Sync every channel of one Team without the picker, by its name or its id |
| `--notebook <name>` | Sync one OneNote notebook without the picker, by its name or its id |
| `--lists <site>` | Sync the lists of one SharePoint site without the picker, by its name, its id or its address |
| `--lists all` | Sync the lists of every SharePoint site without the picker. Loop workspaces and your OneDrive are not included (see [What a SharePoint lists sync writes](notes-onenote-lists.md#what-a-sharepoint-lists-sync-writes)) |
| `--plan <title>` | Sync one Planner plan without the picker, by its title among the plans listed or by its id |
| `--chat <name>` | Sync one Teams chat without the picker, by its topic, by the name of a person in it, or by its id. ask-marcel-office-sync keeps the chat for `update` (see [What a Teams chats sync writes](notes-teams.md#what-a-teams-chats-sync-writes)) |
| `--sites all` | Sync every SharePoint site with all its libraries, without the picker. Loop workspaces and your OneDrive are not included |
| `--loop all` | Sync every Loop workspace without the picker |
| `--onedrive` | Sync your OneDrive without the picker |
| `--teams all` | Sync every Team with all its channels, without the picker |
| `--groups all` | Sync every group inbox without the picker |
| `--todo-lists all` | Sync every To Do list without the picker, and keep the choice: each later `update` also takes the lists made since (see [What a To Do sync writes](notes-tasks.md#what-a-to-do-sync-writes)) |
| `--notebooks all` | Sync every OneNote notebook without the picker |
| `--plans all` | Sync every Planner plan without the picker |
| `--chats all` | Sync every Teams chat without the picker: one-to-one chats, group chats and meeting chats |
| `--max-age <minutes>` | Only with `update`: do nothing if the last update started less than this number of minutes before |
| `--only <kinds>` | Only with `update`: sync only these kinds of source, with commas, for example `mailbox,chats,team` |
| `--skip <kinds>` | Only with `update`: leave these kinds of source out, with commas, for example `lists,plan` |
| `--keep-runs <days>` | Keep the change files and the problem files of `kb/_runs/` for this number of days (default 7; see What changed in each run) |
| `prune --older-than <days>` | Delete the notes that stopped being live more than this number of days before. No call to Microsoft 365 (see [Prune old notes](prune.md#prune-old-notes)) |
| `--delete-unknown` | With `prune`: delete in this one run also the old notes of which no record says whether you wrote in them. Your words in such a note are gone. Never kept |
| `--prune-older-than <days\|off>` | Prune after this sync and after each later sync, and keep the number; `off` removes it |
| `--prune-skip <kinds>` | Leave these kinds of source out of the prune, with commas, for example `site,notebook`. Kept with the number |
| `--prune-keep-folder <name>` | Keep the threads of this mail folder; repeat for more folders. Kept with the number |
| `--prune-keep-list <file>` | Keep each unit of this file, one `<source_kind> <source> <key>` on each line. Read at each prune |
| `--since <day\|all>` | Reach back to this day (`2026-01-31`), or through everything, and keep it for every later run (see [How far back](how-far-back.md#how-far-back)) |
| `--since-days <n>` | Reach back n days from the day of each run, and keep the number for every later run. A whole number from 0 to 36500, not with `--since` (see [A window that moves](how-far-back.md#a-window-that-moves)) |
| `--out <folder>` | Write the knowledge base to this folder (default `kb`). This option has priority over `KB_ROOT`. Use the same folder for each run, because the sync state is in that folder |
| `--time-limit <minutes>` | Only with `update`: end by itself after this time, and go on in the next update. `0` is no limit. Default: 29 when the run is not in a terminal, else no limit (see [An update that nobody watches ends by itself](#an-update-that-nobody-watches-ends-by-itself)) |
| `--dry-run` | Report what would be done and write nothing |
| `--max-size-mb <n>` | Skip files larger than this (default 50) |
| `--concurrency <n>` | How many items to convert at once (default 4); `1` is strictly sequential |
| `--convert-timeout <seconds>` | Stop the conversion of one file after this time (default 120). ask-marcel-office-sync tries the file again on the next run (see [Time limit of a conversion](kb-folder.md#time-limit-of-a-conversion)) |
| `--refresh` | List the sites afresh instead of drawing the picker from the ones last seen |
| `--timezone <zone>` | IANA zone of the knowledge base, for example `Asia/Shanghai`. ask-marcel-office-sync keeps it for all later runs (see Time zone). Default: the kept zone, or the zone of this machine |

## Configuration

Read once at startup, in `src/composition/config.ts`:

| Variable | Meaning | Default |
|---|---|---|
| `KB_ROOT` | Folder the knowledge base is written to. `--out` has priority over it | `kb` |
| `KB_LOG_LEVEL` | Winston level; logs go to stderr, output to stdout. Each log line is JSON and has a `timestamp` in UTC | `error` |

## Keep a copy in git (optional)

ask-marcel-office-sync does not need git and does not read git. The old versions are in `_archive/`, and the
reports are in `_sync-report.md`. To keep a history of each change, you can make the export folder a
git repository:

1. In the export folder, run `git init`.
2. Add a `.gitattributes` file with the line `* -text`. Then git keeps each file as ask-marcel-office-sync wrote it.
3. Add a `.gitignore` file with the lines `.sync-cursor.json`, `.note-texts.json` and `*.~??????`. The cursor file
   changes on each run, and the second file when a note changes. The pattern is for a file that can stay after a stopped write.
4. On Windows, run `git config core.longpaths true` and `git config core.quotepath false`.
5. For the originals and the pictures, use Git LFS, for example
   `git lfs track "*.pdf" "*.docx" "*.xlsx" "*.pptx" "*.png" "*.jpg" "*.gif" "*.zip"`.

Then make a commit after each run that finished, with exit code 0 or 3. In PowerShell:

```powershell
ask-marcel-office-sync update
if ($LASTEXITCODE -eq 0 -or $LASTEXITCODE -eq 3) { git add -A; git commit -q -m "ask-marcel-office-sync update $(Get-Date -Format yyyy-MM-dd)" }
```

In a POSIX shell:

```bash
ask-marcel-office-sync update; code=$?
if [ "$code" -eq 0 ] || [ "$code" -eq 3 ]; then git add -A && git commit -q -m "ask-marcel-office-sync update $(date +%F)"; fi
```

A run that found nothing new changes no file that git keeps, so git has nothing to commit.
