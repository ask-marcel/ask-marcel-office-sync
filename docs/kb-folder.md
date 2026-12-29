# The folder that it makes

## What lands in `kb/`

```
kb/
  .sync-settings.json                      how far back the runs reach (a day, a number of days, or all), the time zone,
                                    the prune number, if any (see Prune old notes), and the choice of every
                                    To Do list, if made
  .chosen-sources.json            what you chose and is not in the copy yet (see Run)
  .reread-sources.json            the sources whose record was damaged and that are not read whole again yet
                                    (see A record that cannot be read, or is damaged); only when there was one
  .sync.lock                      the process that writes to kb/ now (see Run); deleted at the end of the run
  .last-update.json                 the start time of the last update that got to the end (`at`),
                                    and of the last run of any kind (`last_run`), with `changed_notes` when
                                    that run copied notes in which somebody may have written
  _runs/<stamp>/changes.jsonl       one line for each item that the run changed (see What changed
                                    in each run)
  _runs/<stamp>/problems.jsonl      one line for each item that the run could not get (see What
                                    changed in each run)
  _sync-report.md                   what the last run left behind, every source in one file
  .sync-aside.json                  files let go that did not move to _archive/ (see Re-running)
  Picked/...                        the items that `ask-marcel-office-sync get` fetched one at a time (see Get one
                                    file or one mail conversation)
  .kept-moves.json                  changed files that a stopped prune moved and that no run has named yet
                                    (see Prune old notes); only when there was one
  .unnamed-copies.jsonl             copies in _archive/ that no run has named yet, for example because a source
                                    had to stop; the first run that gets to the end names them and deletes the list
                                    (when the disk refuses this list too, no run names the copy: look in _archive/)
  _archive/kept/...                 old notes and files that you changed: a prune moved them here and did not
                                    delete them (see Prune old notes)
  _archive/2026-10-13/...           the earlier copy of each file, under the day of the run that
                                    moved it: deleted at the source, renamed, moved, or replaced by
                                    an edit (a second copy of one path that day goes under 2026-10-13-2/)
  SharePoint sites/<Site>/
    .sync-state.json                what has been synced, and where the next run resumes
    .sync-cursor.json               when the last run ran, and the delta cursors (see Re-running)
    .note-texts.json                a short code of the last text of each note, to see if you wrote in it
    _sync-report.md                 what did not make it in, and why (only when there is something)
    _members.md                     who can open the site
    <Library>/
      _index.md                     every document, the one changed last first
      <SharePoint folders mirrored>/
        Roadmap.pptx.md             slide text
        Roadmap.pptx.pdf            the rendered deck
        Contrat.pdf                 the original
        Contrat.pdf.md              its text layer
        Contrat.docx                the original
        Contrat.docx.md             the text, with a link to each picture at its position
        Contrat.docx.media/         those pictures, kept as files
  Loop workspaces/<Workspace>/      the same shape, for a Loop workspace
  OneDrive/<Owner>/                 the same shape, for a personal OneDrive
  Group inboxes/<Group>/            a group's conversations (see the mailbox layout below)
  Mailbox/                          your own Outlook mailbox
  Calendar/
    .sync-state.json                every event filed
    _agenda.jsonl                   each occurrence from 7 days back to 14 days forward
    _meta/people.jsonl              who is in each meeting, with the address
    2026-09-12/                     the day each event starts
      Offsite planning.md           the event: when, where, who, how to join, what it is about
      Offsite planning.attachments/ what the invitation carried, as markdown, and each Word file,
                                    workbook and large CSV itself
  People/
    .sync-state.json                who is filed, and a fingerprint of what each page was made of
    _org-chart.md                   everyone under their manager, linked to their pages
    Jane Doe.md                     one page per colleague
  To Do/<List>/
    .sync-state.json                which tasks are filed, and what each one last looked like
    _index.md                       the open tasks by due day, then the completed ones
    2026-09-12/                     the day each task is due
      Book the venue.md             the task, its notes, its steps and what it links to
    undated/                        the tasks with no due day
  OneNote/<Notebook>/
    .sync-state.json                every page filed, and what it last looked like
    <Section group>/<Section>/      the notebook's own structure
      Kick-off.md                   one page
  SharePoint lists/<Site>/
    .sync-state.json                every list filed, and a fingerprint of what its table was made of
    Projects.md                     one table per list
  Planner/<Plan>/
    .sync-state.json                every task filed, and the etags its page was made from, and the day its details were read
    _board.md                       the whole plan as one table, linking each task
    <Bucket>/
      Book the venue.md             one task, under the lane it sits in
  Teams/<Team>/
    .sync-state.json                every post filed
    <Channel>/
      _index.md                     every post, the latest activity first
      2026-09-10/                   the day each post was first posted
        Venue for the offsite.md    the post and its replies, as one thread
  Chats/
    .sync-state.json                the chats that ask-marcel-office-sync follows, and each day filed
    _index.md                       every chat, the latest message first
    _meta/people.jsonl              who is in each chat, with the address
    <Chat>/                         the topic, the meeting title, or the names of the other people
      _index.md                     every day of the chat, the latest first
      2026-11-13.md                 the messages of that day, in order
      2026-11-13/_linked/           the files shared that day: the original, its text, its card
      2026-11-13/_inline/           the pictures pasted that day
```

Sources are shelved under the same headings the picker offers them under, so a source is found again
under the heading it was chosen from. A Microsoft 365 group is a site and an inbox wearing one title,
and the two halves land on different shelves: its documents under `SharePoint sites/`, its
conversations under `Group inboxes/`. Reports and summaries still spell out `(group inbox)` after the
name, where a bare name would leave a reader guessing which half they are reading.

A source keeps the folder that it was filed in first, also when it gets another name at Microsoft and you choose it again. Only the
folder of a plan follows its name. Version 0.4.0 and earlier ones made a second folder then, and kept both up to date. When you have
two such folders, both stay. To have one, delete the one with the older name.

Each document goes in the folders that it has in SharePoint. There is no day folder. Thus the path of
a document changes only when you rename or move the document at the source, and links to it continue
to work. The `_index.md` file of each library lists the documents, with the document that changed
last at the top. Each line shows the day of the change, the path as a link, and the person who made
the change.

When you rename or move a document at the source, ask-marcel-office-sync converts it again at its new path. Thus
the front matter, the `source:` link and the links to its pictures show the new place. The earlier
files of the document go to `_archive/`.

When you rename or move a folder, Microsoft Graph sends the folder only, and not the documents in
it. Thus the state of each library keeps its folders by id. ask-marcel-office-sync reads each document under the old
path of the folder again by id, and converts it at its new path. A document that Graph no longer has
goes to `_archive/`.

When ask-marcel-office-sync reads a library whole, it gets a list of each document of the library. Thus ask-marcel-office-sync moves
to `_archive/` each recorded document that is not in that list. The report names each such document
with `no longer at the source`. A run with an earlier `--since` day reads each library whole and
compares the result with the state.

Before an edit replaces a document, a task or a Teams post, ask-marcel-office-sync moves the earlier version to
`_archive/<day of the run>/`. There, it keeps the path that it had in `kb/`. A file that you delete,
rename or move at the source goes there too. If the folder of that day already holds the path,
ask-marcel-office-sync uses `<day>-2`, then `<day>-3`. Thus ask-marcel-office-sync never writes over an archived copy, and the
knowledge base keeps each earlier version without git. A move also deletes each folder that it makes
empty.
