# Run it, and keep it up to date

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
press `p` for it (see What a people sync writes). Taking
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
out until you name it (see What a people sync writes):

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
a source that you have no access to, are in [docs/chosen-sources-file.md](docs/chosen-sources-file.md).

Only one ask-marcel-office-sync process at a time writes to one knowledge base. Each run that writes (`update`, a
named run, a sync from the picker, `get`, `prune`) makes the file `kb/.sync.lock` at its start. The file
holds the process id, the start time and the command. The run deletes the file at its end, also
after an error. A second run on the same knowledge base stops at once with exit code 4. Its message
gives the process id, the command and the start time of the first run. A dry run makes no lock
file and is not stopped by one. If the process in the file does not run any more (for example, the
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
