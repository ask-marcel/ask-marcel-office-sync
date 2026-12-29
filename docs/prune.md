# Delete old notes

The front page is the [README](../README.md), and all pages are in [this list](README.md).

### Prune old notes

A knowledge base that gets a sync each hour grows with no limit. A prune deletes the notes that
stopped being live more than a number of days before the day of the run. Microsoft 365 keeps the
source, so a deleted note can come back. What you wrote into a note yourself does not come back, so a prune
does not delete it (see What you wrote yourself, below). A prune makes no call to Microsoft 365.

```bash
ask-marcel-office-sync prune --older-than 30 --dry-run
```

```bash
ask-marcel-office-sync prune --older-than 30
```

```bash
ask-marcel-office-sync update --prune-older-than 30
```

- `ask-marcel-office-sync prune --older-than <days>` does one prune.
- `--prune-older-than <days>` on a sync keeps the number in `kb/.sync-settings.json` (`"pruneDays"`). That
  run and each later sync prune after the sync. A sync that stops (for example, the sign-in lapsed)
  does no prune. `--prune-older-than off` removes the number.
- `ask-marcel-office-sync prune` with no `--older-than` uses the kept number. With no number at all, it stops with
  exit code 2. There is no default number: with no number, ask-marcel-office-sync deletes nothing.
- The number of days is a whole number from 1 to 36500. ask-marcel-office-sync counts the days in the time zone of
  the knowledge base, as for `--since-days`.
- `--dry-run` deletes nothing and writes nothing. It gives each unit that the prune deletes, and the
  reason why each old unit stays.
- `--delete-unknown` works only with the command `prune`. It also deletes the old notes of which no record says whether you wrote in
  them (see What you wrote yourself, below).
- `--prune-skip <kinds>` leaves out kinds of source, with commas: `mailbox`, `calendar`, `todo`,
  `plan`, `site`, `loop`, `notebook`, `team`, `group`, `chats`, `archive` or `picked`.
- `--prune-keep-folder <name>` keeps each thread that has a mail in this mail folder. Give the option
  again for more folders. ask-marcel-office-sync keeps these two options with the number. They stay until you
  name them again: `update --prune-older-than 60` changes only the number, and with `--prune-skip site` also the kinds, but
  not the folders. A `prune` by hand follows them too, also when the settings hold no number. `--prune-older-than off` takes the number and both
  options away.
- `--prune-keep-list <file>` keeps each unit of the file. Write one unit on each line:
  `<source_kind> <source> <key>`, the three fields of a row of the change file (see The change file).
  Separate the fields with tabs, or with spaces when the key has no space. ask-marcel-office-sync skips an empty line
  and a line that starts with `#`. ask-marcel-office-sync reads the file at each prune and does not keep it.

A window that reaches further back than the prune number stops the run with exit code 2, because
each sync would get back what the prune deletes. An example is `--since-days 14` with
`--prune-older-than 7`. A day that you give with `--since` before the limit of a kept prune number
also stops the run. A kept first day is not refused.

**The rule.** A prune deletes a full unit or nothing of it. Only the files that you changed are kept apart (see What you wrote yourself, below). A unit is one note with its own files: a
mail thread with its `_attachments/` and `_linked/` files, a thread of a group inbox, a post of a
channel, a day of a chat, a OneNote page, an event, a task, a file of a library (a SharePoint site, a
OneDrive or a Loop workspace) with its converted copies, a day folder of `_archive/`, or an item of
`Picked/`. A live unit stays. For a unit that is not live, the age counts
from the last moment that it was live, never from its start. When ask-marcel-office-sync cannot tell, the unit stays.

| Unit | Live while | Age counts from |
|---|---|---|
| Mail thread | A mail has an open follow-up flag, a mail is an unsent draft that is not in Deleted Items or in Junk Email, or a mail is in a keep folder | The last mail of the thread |
| Thread of a group inbox | (never) | The last post of the thread |
| Post of a channel | (never) | The last activity of the post: a reply or an edit |
| Day of a chat | (never) | The day of the note |
| OneNote page | (never) | Its last edit |
| File of a library | A unit that stays links to it: a mail thread, a thread of a group inbox or a day of a chat | Its last change |
| Single event, exception of a series | Its end is not before the limit day | Its end |
| Recurring series | The rule has no end, or its last day is not before the limit day | The day after the last day of the rule |
| To Do task, Planner task | It is not completed, or it repeats | The day that it was completed |
| `_archive/<day>/` | (never) | The day of the folder |
| `Picked/` item, also in `Picked/Local/` | (never) | The time that `ask-marcel-office-sync get` wrote its files |
| People, SharePoint lists | Always | Never pruned |

A unit of the keep list stays. These units also stay, because ask-marcel-office-sync cannot tell their age:

- A thread written before ask-marcel-office-sync kept the flags of its mails. It stays until a new mail comes.
- A series whose rule ends after a number of occurrences.
- A unit that a sync must try again: a mail thread, a thread of a group inbox, a post, an event, a task, a
  OneNote page or a file of a library. A new mail or a new reply can wait for that try. It stays until a
  sync writes it or removes it. An event goes by its age all the same when only a file of it could not be
  read three times. An event that Microsoft 365 refuses itself stays also after three tries, because it can
  have been moved to a later day. A mail thread or a file of a library that is in the queue of its sync also stays.
- Each file of a library, when the state of the mailbox, of a group inbox or of the chats is there
  and ask-marcel-office-sync cannot read it (`links not known`).
- An event or a task that no sync wrote since this version. Each sync of To Do and Planner keeps
  the day of completion of each task. The calendar keeps the end of an event when it writes the event.

A draft in Deleted Items or in Junk Email does not keep its thread. The mailbox sync gets the ids of
these two folders from Microsoft 365 one time, by names that are the same in each language, and keeps
them in its state. Until the sync knows an id, each draft keeps its thread. An open flag keeps its
thread in each folder.

No state keeps a link to a OneNote page or to a post of a channel. Thus a prune deletes them by their
last edit and the keep list only. To keep each page, use `--prune-skip notebook`.

A file of a library stays while a unit that stays links to it. The dry run gives the reason
`linked from <note>`. A unit that the same prune deletes does not keep a file, in a dry run too. The
units of a kind that `--prune-skip` leaves out all stay, so each of their links keeps its file.

**What you wrote yourself.** Before a prune deletes an old unit, it looks at each file of it. The short code of the last text in
`.note-texts.json` says whether the file is still as ask-marcel-office-sync wrote it (see [What lands in `kb/`](kb-folder.md#what-lands-in-kb)).

| The file | What the prune does |
|---|---|
| Is as ask-marcel-office-sync wrote it | It deletes the file. |
| Was changed, for example with your words | It moves the file, as it is, to `_archive/kept/`, at the path that it had. The other files of the unit are deleted, so a link in your note to one of them leads nowhere. The row of the unit gives the place of the note in `archive_path`. |
| Has no code, or cannot be read | The full unit stays in its place, since nobody knows whether you wrote in it, until you ask to delete it. A sync that writes the note again gives it a code. |

The first line holds for a note of version 0.4.0 or later. A copy that began with version 0.3.0 has no codes until a sync writes the
notes again, so most of its old notes stay. No prune looks at `_archive/kept/`: move or delete there what you do not need. When a
note of that path is there already, the next one goes to `_archive/kept-2/`.

In a day folder of `_archive/`, a prune looks at each copy by itself. A copy goes when it is only a text of
ask-marcel-office-sync, which `kb/.note-texts.json` says, or when the same text still stands in its note, in `_archive/kept/` or in a
newer copy. A copy that you changed goes only when that other one stays for certain: it is in `_archive/kept/`, or known to be changed too. Each other copy stays where it is. Older versions did not write that down, so for their copies only the second case counts.

To delete the old units with no code too, use `ask-marcel-office-sync prune --older-than 30 --delete-unknown`, for the copies in `_archive/` too.
**What you wrote into them is then gone.** Look at the same command with `--dry-run` first. The option holds for this one run, and
ask-marcel-office-sync never keeps it. A file that it knows you changed still goes to `_archive/kept/`, or stays in `_archive/`. A file that cannot be
read stays.

A `.note-texts.json` that is damaged, empty, of another version or not readable at that moment can have said that you changed a note. So a
prune deletes no note that this file does not name, also with `--delete-unknown`, and says so. This holds after ask-marcel-office-sync
has written the file again (`"gap": true` in it), until a sync writes the note again. You can delete such a note by hand.

The output counts these files and units apart, with their size, and `--dry-run` names each of them. After such a prune, by
the command or by an update, `kb/.last-update.json` has the field `kept_notes`: how many files went to `_archive/kept/`, and the
folders. It stays there until another prune keeps something. `run` in it is the start of the run that kept them. There is no `run` when
that is the run in `last_run`. When another program
holds a changed file open, its unit stays whole, the run ends with exit code 3, and the next prune tries again.
Before a prune moves a changed file, it writes both paths into `kb/.kept-moves.json`. When the prune is stopped, the next one names each file that
was moved, and counts it in `kept_notes`. Then it deletes this list.

**What a prune deletes for one unit.** The note and the files of its folder, its lines in
`Mailbox/_meta/*.jsonl`, `_index.md` and `_board.md`, and the folders that the delete makes empty.
ask-marcel-office-sync writes the `_index.md` of a channel, of a chat, of `Chats/` and of a library again from the
units that stay. The people of a pruned meeting leave `Calendar/_meta/people.jsonl`, and a pruned day leaves the line of its
chat in `Chats/_meta/people.jsonl`. In
`Calendar/_agenda.jsonl`, the line of the occurrence stays with `"note": null`, as a sync writes an
occurrence that has no note. A picture of `Mailbox/_inline/` goes only when no thread that stays
shows it. A picture that you changed goes to `_archive/kept/` then, and one with no code stays; the output counts and names both. The pictures of `Picked/Mailbox/_inline/` stay.
A pruned unit does not go to `_archive/`, except the files that you changed.
The next calendar sync writes the note of a series again when one of its exceptions was pruned.

**The rows.** Each pruned unit gives one row with `"kind": "pruned"` in the change file. `ask-marcel-office-sync
prune` writes its own `kb/_runs/<stamp>/changes.jsonl` and prints the `changes:` line. A sync that
prunes writes the rows after its own rows, in the same file.

**Files of stopped runs.** A run that was killed during a write can leave a file with a name that ends in `.~` and
six characters. It holds the text of the note, for example an old mail. A prune deletes each such file in
the folder of the knowledge base whose last write was before yesterday, whatever `--prune-skip` leaves out.
The output counts them on a line of their own, `leftover files`, and a dry run gives their names. When the folder cannot be listed, this line says so and no such file is deleted.

**No return with no cause.** Each state that a prune changes keeps the limit day of its last prune
(`"prunedBefore"`). When ask-marcel-office-sync reads a source whole (a refused cursor, a lost cursor file, the
4,000-mail rule, To Do, Planner and OneNote at each run), it does not write again a unit that the
state does not hold and that a prune would delete now. A unit with a cause comes back in full, with an
`added` row: a new reply in the thread, a new post, an open flag, a later end, a task opened again, an
edit of a page or of a file. A day of a chat comes back only with an earlier day that you give by
hand. A run that reaches further back than the cursors, with a day that you give by hand, removes the
mark of the mailbox, the calendar, a group inbox, a team, the chats or a site, and gets the old units
again. For a site, one library that reaches further back removes the mark of each library of the site.
A day removes the mark one time for each library, channel and chat, and one time for a source with no such parts. A
prune after that run counts again, also while Microsoft 365 still refuses one of them (`"reachedBack"` in the state).
The prune also notes the first day that `kb/.sync-settings.json` keeps then. So a prune made after you gave a day
counts, also when no run could read the source back to that day yet.

**A prune that stops.** The prune first moves the files that you changed, then it writes the rows, then the state, then it deletes the files.
The state keeps the files to delete (`"pruneOwed"`) until they are gone. If the process stops after
the state was saved, the next prune deletes these files first. A file that ask-marcel-office-sync cannot delete goes
into `kb/.sync-aside.json`, the run ends with exit code 3, and the next run tries to delete it again.
A second prune with the same number deletes nothing.

The output gives one line for each source and one total line:

```text
Mailbox: 12 pruned, 3 kept by a rule, 4.2 MB freed
prune: 20 pruned, 5 kept by a rule, 6.1 MB freed
```

A prune reads and deletes nothing outside the folder of the knowledge base. It does not follow a link
or a junction out of that folder.
