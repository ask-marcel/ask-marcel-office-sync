# Run it again: changes, stops and repairs

The front page is the [README](../README.md), and all pages are in [this list](README.md).

## Re-running

Each run stores the cursor Graph gives it, so a second run reads only what changed: an unchanged
library converts nothing. State is written after every single file, so stopping a run mid-way
(Ctrl-C) loses at most the file in flight, and the next run picks up from the same place. ask-marcel-office-sync
converts a file that you rename or move in SharePoint again at its new path. The earlier files of
that file, the files of a deleted file and the earlier version of an edited file go to
`kb/_archive/<day of the run>/`.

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

A run that finds nothing new at the source changes no file in `kb/`, with three exceptions. The first
is the `.sync-cursor.json` beside each `.sync-state.json`. That file holds the time of the last run
and the delta cursors, which change on each run. The second is `kb/.last-update.json`, which each
`update` and each named run that gets to the end writes (see Run). The third is `kb/.new-sources.json`, which a full `update` writes after
each look for new sources. A run in which you choose sources also writes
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

A run that is stopped by force can leave a note that no record names. So can a run in which the disk refused a note, for example
because the file was open: the files beside that note are there already. When the item is deleted, or gets another name, before
the next run, no run writes over what was left. So ask-marcel-office-sync writes one line into
`kb/.new-notes.jsonl` before it makes a new note: its path, a short code of its text, the day, and its source. The next run
that gets everything of the source looks at these lines, also when the source has another name since. A note that no record
names, and that still has exactly the text of the tool, goes to `_archive/`. A note in which somebody may have written stays
where it is. The screen names both one time. No change file tells such a move as a deleted item.

The line waits while the source is not read completely, or has nothing to save. That is so when:

- Microsoft refuses a part of the source, or an item of it waits for a next try;
- a list ends before its end, also the list of chats when the run does not name that again;
- the list of the threads of a group, or the lists of the members of all teams, name nothing;
- a conversation of the mailbox or of a group inbox still waits for its turn, because the time of the run was over;
- the run of the mailbox went on with the work of a run that was stopped. The run after it finds no such work;
- a run of the chats or of a group inbox finds nothing new.

A run that is stopped can also have moved an old note to `_archive/`, to make room for the next one. When the item is then again
as it was, for example under its old name, no run would write the note again. So ask-marcel-office-sync writes a line before such a
move too. The next run of the source puts the file back when the record still names exactly this file and nothing is in its place, and
the screen says so. A run that was not stopped never does that. This asks Microsoft nothing. A note that you delete or move by hand has no such line: it stays away until its item
changes, as before. A note that a prune deleted does not come back either.

After 60 days a line goes, and the note stays where it is: delete a left one by hand. In these cases a note or a file can stay too:

- A file beside a note, such as an attachment, stays while its note stays or is in use.
- When a run was stopped two times at the same note, its attachment can stay. The screen names it.
- A file that no record names, or whose name differs from another one only in capitals, does not come back from `_archive/`.
- When the disk refuses the record of a source after such a move, the note does not come back by itself: look in `_archive/`.
- A note whose name differs from one in use only in capitals stays, and no line names it.
- When a channel of a team gets another name before its first record was saved, its note stays.
- Version 0.6.0 and the versions before it wrote no such line, so what they left, or moved to `_archive/`, is not found.

A library of a site, a OneDrive and a Loop workspace need no line: they save their list of work first.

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
