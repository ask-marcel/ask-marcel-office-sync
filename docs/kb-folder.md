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

Two different SharePoint sites can share a display name (most often an unedited template title). The
picker shows each one's address alongside the name so they can be told apart before choosing, and if
a sync would otherwise land in a folder another site's `.sync-state.json` already claims, it is
written under a disambiguated one instead (`<Site>-<hash>/`) rather than merging into it. A notebook, a group
inbox, a To Do list, a Team, the lists of a site and a plan do the same, for example `To Do/Tasks-4f1c09ab/`. Names that
differ in capitals only count as one name, since Windows and macOS read them as one folder. The source whose id is in the
`.sync-state.json` of a folder keeps that folder in each later run, also when the other one is deleted or gets a new name.
The report of the run that makes the new folder names it. A To Do list that was made again under the name of a deleted one takes over its folder.

ask-marcel-office-sync 0.3.0 had one folder for each name of these five kinds. Two Teams of one name were mixed in one
folder: the first run of 0.4.0 finds the channels of the second Team by the id in their notes and reads them into its own
folder, and the notes that they have in the first folder stay there. The report says so.

Two group inboxes, To Do lists, plans or lists of sites of one name took the place of each other. If you chose two of
them with 0.3.0, you see one folder, for example `Planner/Move/`, with the notes of one of the two. The notes of the other
one are in `_archive/<day of the run>/Planner/Move/`, or are not there at all. ask-marcel-office-sync does not know the missing
one any more and does not name it: choose it again, and it gets its own folder. Its old notes stay in `_archive/`.

Known limit: a source that got a new name in Microsoft 365 needs no new choice, each update goes on with it. When you
choose it again, a site, a notebook, a group inbox, a To Do list or a Team is copied a second time under the new name. A
plan is not: it moves to the folder of its new name by itself.

### Names on disk

ask-marcel-office-sync makes each name safe on Windows, macOS and Linux:

- A character that Windows does not accept in a name (`/ \ : * ? " < > |`) becomes `_`.
- A name that Windows keeps for a device (`CON`, `PRN`, `AUX`, `NUL`, `COM1` to `COM9`, `LPT1` to
  `LPT9`) gets `_` after it, also with an extension: `nul_.txt`.
- A name that git reads as its own (`.git`, `.gitignore`, `.gitattributes`, `.gitmodules`) gets `_`
  in front of it.
- Windows and macOS read two names that differ only in letter case as one file, so the second name
  gets a suffix. An item whose title changes only in letter case keeps its file.
- The name of a To Do task is the first 80 characters of its title, cut at the end of a word. The
  heading of the note has the full title.
- The pictures of a document are numbered in sequence: `image-01.png`, `image-02.jpeg`.

Windows does not accept a path longer than 259 characters, counted from the drive letter, unless
long paths are on for the whole machine. ask-marcel-office-sync measures where the export folder is on the disk and
cuts a name when its path is too long. The cut name keeps its extension and gets 8 characters
of a hash of the full name, for example `Contrat de service avec le fournis-4db6e62d.docx.md`.
ask-marcel-office-sync keeps room below each name for what it adds later, such as the pictures of a document and
the `_archive/` folder. If a write still fails because its path is too long, the report gives the
length of the path that Windows refused. A write goes first to a temporary file, 8 characters longer
than the path, so the report can give 8 characters more than the path of the note.

ask-marcel-office-sync cuts the name of a file, but not the name of a folder. The deepest path that ask-marcel-office-sync makes
from its own names is the note of a mail thread: 151 characters below the export folder. Thus on
Windows, a sync (`ask-marcel-office-sync`, `ask-marcel-office-sync update`, or a source that you name) refuses an export folder
longer than 108 characters, counted from the drive letter. The run stops with exit code 2 and a
message that gives the length of the folder. Windows counts a short folder name, for example
`C:/Users/ABCDEF~1`, as you write it. A folder name that comes from the source (a plan, a bucket, a
folder of a site) has no length limit. Below such a folder, a path can still be too long, and the
report gives its length.

`ask-marcel-office-sync get` writes one item, thus it accepts an export folder of all lengths. ask-marcel-office-sync cuts the names
to the room that the folder leaves. If the path of the note is still too long, the get stops with
exit code 1. The message gives the path that Windows refused and its length. If ask-marcel-office-sync cannot write
an attachment or a linked file of a conversation, the get also stops with exit code 1. The message
gives the path of the note, and the path and the length of each file that ask-marcel-office-sync did not write.

Every generated markdown file opens with where it came from. A `source` that is a real SharePoint or
OneDrive link carries `?web=1`, so clicking it opens the browser viewer directly instead of prompting
to launch a desktop app; a mail conversation or a linked-drive-item source, neither a real URL, is
left as its plain label.

```yaml
---
source: https://tenant.sharepoint.com/sites/X/Roadmap.pptx?web=1
site: Espace Contoso
library: Documents
path: Projets/Roadmap.pptx
item_id: "01ABC..."
drive_id: b!one...
last_modified: "2026-05-12T09:31:00Z"
modified_by: Jane Doe
synced_at: "2026-07-23T14:00:00Z"
pdf: ./Roadmap.pptx.pdf
---
```

`item_id` and `drive_id` are the Graph ids of the file and of its library. The id of the file stays
the same when the file gets a new name or moves to a different folder of its library. The first run
of a library after an upgrade from a version with no ids adds them to the notes on disk. It
downloads no file for this.

### How each kind of file is handled

| Source | What you get |
|---|---|
| docx, docm, doc | the original, plus markdown holding its text |
| csv, odt/odp, msg, txt, md, html, json, sarif, xml, yaml, log | one markdown file |
| xlsx, xls, xlsm, ods | the workbook, plus markdown holding its cell text |
| loop, fluid, whiteboard | one markdown file, rendered by Graph since the page holds no text of its own |
| pptx | markdown for the text, plus a PDF of the slides (markdown alone when the source will not render it) |
| ppt, rtf | a PDF, plus markdown read back from it |
| pdf | the original, plus markdown holding its text layer |
| ics | one markdown record of each meeting and task: what it is called, when, where, who was asked, what it says |
| url | one markdown file linking where the shortcut goes, when that is a web address |
| eml | a folder: the message as markdown, and every file it carried taken out of the base64 it travelled in |
| zip | a folder that holds the archive and one markdown file for each document in it (a zip attached to a message also gets a manifest with the text of each file) |
| jpg, png, gif, webp, bmp, tiff, heic | the image, plus a markdown note pointing at it. The note says: "ask-marcel-office-sync does not read the text of a picture. Open the file beside this note." |
| svg | the file, plus a markdown note pointing at it |
| anything else | left in SharePoint and named in `_sync-report.md` |

A workbook is kept as it came as well as read. The conversion yields cell text and nothing else, so
a formula, a second sheet, a number format and a chart survive nowhere but the file itself; the
markdown names it under `original:`. A Word document is kept too, because its text does not hold a chart,
a SmartArt drawing, a formula, or whether a box is ticked. Every other document kind is markdown alone,
since for text the markdown is the content.

Version 0.4.0 is the first that keeps a Word document. It does this for new documents and for documents
that change. For a document that was copied before, the note stays alone until the document changes: an
update does not download all your Word documents again. The exception: when the first update asks again for a
whole mail or meeting because one of its files needs a repair, the Word documents of that mail or meeting are
kept too. A Word document that a password closes, or that is damaged, is not kept. A Word document inside an
Outlook file (`.msg`), or inside a mail that is attached to another mail, gives only its text.

Close a file of the copy before an update. While a file is open in another program, a new version of it
does not come. Its note waits too, but not the note of a file of a meeting. The report names the file and says what to do. A run tries again: the first three runs each time,
then one time a day until the file is closed.

A note does not hold a sheet of more than 50,000 cells. The note says so in its place, and
`_sync-report.md` names the sheet. The workbook is beside the note. A CSV file of that size is kept beside
its note too.

A CSV, HTML, XML or other text file can be in UTF-8, in UTF-16 or in Windows-1252, which Excel and Notepad
on Windows write. An HTML or XML file can also name another character set, but not ISO-2022-JP. The note has the correct
text for each of them. A CSV or a text cannot name its character set: one in another set, for example Windows-1251 or
GBK, is read as Windows-1252, and its letters are then wrong in the note. The same is true for a text file inside a zip, a
`.msg` or an attached mail. A CSV can have a comma, a `;` or a tab between its cells.

ask-marcel-office-sync puts a zip file of a library into a folder with the full name of the zip file, for example
`Livraison.zip/`. The markdown of each file in the zip file goes into this folder too, in the folders
that the zip file holds. A zip file can hold all its files in one folder with the name of the zip
file. Then ask-marcel-office-sync does not make that folder again. A saved email (`.eml`) of a library also goes into
a folder with its full name, for example `Fwd.eml/`.

A zip file that is attached to a message, or that a message links to, goes into a different folder.
This folder has the name of the zip file without `.zip`, and it is adjacent to the card of the zip
file.

A link from one file in a zip file to a different file in it goes to the markdown of that file. Thus
the pages of a report in a zip file link to each other.

The converter reads the first 100 files of a zip file. When a zip file holds more files,
`_sync-report.md` names the files that stay in the zip file, for example `Contracts.zip, files 101 to
150`. The manifest of a zip file that is attached to a message also gives the number of these files.

A saved email is unpacked the way an archive is. The library has no parser for raw MIME and hands
the file back whole, which means every attachment sits in the middle of the text as base64, so the
message is read here instead: the header block, the text in whatever encoding a 7-bit transport
forced on it, and each file it carried written as a file and converted like any other. A file of a
kind nothing can read keeps the file and loses only the text.

A meeting invitation is read rather than kept. What survives is the summary, the time exactly as the
invitation states it (no timezone is converted, since there is no zone database here to do it with),
the location, the organiser, everyone asked, the recurrence rule, whether the invitation is a
cancellation, how long it lasts, the days that a series leaves out, the link, the attachments, the
comments, the categories and the description. When the mail or the event that the invitation came
with surely has the same description, the note says so and does not give it again. A file that is
inside the invitation is named, and its content is not in the note. A task of a calendar file is
there too, with its days and its status. What goes is the block of daylight-saving rules, the
reminders, the journal entries (`VJOURNAL`) and the vendor properties.
