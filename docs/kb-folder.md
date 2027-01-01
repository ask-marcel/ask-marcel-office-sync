# The folder that it makes

The front page is the [README](../README.md), and all pages are in [this list](README.md).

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

## What lands in `kb/`

```
kb/
  .sync-settings.json                      how far back the runs reach (a day, a number of days, or all), the time zone,
                                    the prune number, if any (see Prune old notes), and the choice of every
                                    To Do list, if made
  .chosen-sources.json            what you chose and is not in the copy yet (see Run)
  .left-out.json                  the senders and conversations whose text is not copied (see
                                  [Mail in the copy](notes-mail.md#leave-out-a-sender-or-a-conversation))
  .left-out.lock                  the `leave-out` command that writes this list now; deleted at its end
  .new-sources.json               what is new for you in Microsoft 365 and is not copied, one look in 24 hours (see
                                  [Run](run.md#new-sources-that-are-not-copied))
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
  .new-notes.jsonl                  notes that a run makes or moves aside and that no record knows yet (see Re-running);
                                    it is gone after a run that got everything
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

### Pictures and scanned PDF files

ask-marcel-office-sync does not read the text of a picture. It keeps each picture and each scanned PDF as a file, and
the markdown has a link to the file. An agent that can read pictures opens the file from the link.
ask-marcel-office-sync needs no Python.

Older versions had the options `--ocr`, `--no-ocr` and `--ocr-lang`. These options are now
unknown options: a run that gives one of them stops with exit code 2. Remove them from your scripts.

A knowledge base that an older version wrote with `--ocr` can have OCR data. ask-marcel-office-sync does not read
this data and does not delete it:

- The folder `kb/_meta/ocr` holds the text that OCR read. You can delete it.
- A note can have OCR text below a picture, and a markdown companion can have a line `ocr: ...`. The
  text and the line stay until ask-marcel-office-sync writes that note again, for example when its source changes.
- A state file that an older version wrote still loads. The pictures that OCR read are not fetched again.

A Word document in a library keeps its pictures in the text. ask-marcel-office-sync writes each picture to a
`<name>.media/` folder adjacent to the markdown, and the text has a link to the file. The names show
the sequence in the text: `image-01.png`, `image-02.jpeg`. A picture that the document shows more
than one time is one file.

An Excel workbook does not give the position of its pictures. Thus ask-marcel-office-sync gets the pictures of a
workbook as a different step, and writes them in the section `## Images` at the end of the markdown.
Each entry is a link to its picture. A Word document that is attached to a message
also gets the section `## Images`. The converter of an attachment cannot put the pictures in the
text. The head of a thread does not show these pictures, because the markdown of the document has a
link to each picture.

Version 0.3.0 left out the pictures of some workbooks and scanned PDFs of mails, group inbox posts and chats. The
first `update` of a later version gets them one time from the files on your disk, with no call to Microsoft 365. A run
that stops goes on from where it was. A file larger than 20 MB is left, because its pictures can use more than half a
gigabyte of memory: the report names it. To get its pictures, copy the file out of the export folder and give the
path of the copy: `ask-marcel-office-sync get "<path of the copy>"`. The result goes in `kb/Picked/Local/`.

Version 0.3.0 also left out a part of some files: the table of a CSV file with more than 50,000 cells, and the quoted
earlier mails in a mail that is a file (`.eml` or `.msg`). The first `update` of a later version repairs the files that
you have already, one time. It asks Microsoft 365 again for the CSV files and the saved mails of a library, of a mail,
of a post, of a meeting and of a chat. A mail that was in a zip, or in another saved mail, is read from the zip or the
mail on your disk, with no call. A line on the screen says how many files were repaired. A run that stops goes on in the
next one. A file that is gone at the source keeps its old note. Each saved mail (`.eml`), but not one of a meeting, is
asked for one more time, since 0.3.0 lost the text files that it carried (`.csv`, `.txt`, `.html`) and the note does not
show that. One that is written in HTML only had its raw HTML in the note. A large CSV file in a zip or in a saved mail
is on your disk in full, so its note only says it in plain words: open the file itself. The empty note of a zip in a
saved mail gets the text of the files in the zip, from your disk. A large CSV file of a meeting now comes beside its note,
as one of a mail does, and the report names it one time.

Up to version 0.4.0 a CSV file with `;` or a tab between its cells was cut at its commas, so the numbers in its note can be wrong. The first
`update` finds such a note by the signs in its cells and reads the file again, one time. A table in a zip or in a saved mail is
made again from your disk. A file that cannot be read keeps its old note, and the screen names it one time.

Version 0.3.0 read each CSV and HTML file as UTF-8. A file in Windows-1252 or UTF-16 has wrong letters in its note then:
`�` in place of an accent, or gaps between the letters. The same first `update` asks for these files again, one time,
wherever they came from, and also for a text or an XML file of a library that version 0.3.0 could not read. A text or an
XML file of a meeting that 0.3.0 could not read is not asked for again: open it in the meeting. A note that has such
signs after that too is not asked for again.

These repairs write a note again although nothing changed at the source. Version 0.3.0 did not keep what it had written
last, so ask-marcel-office-sync cannot be sure that a note is still as it was. So each old note that a repair writes over
is first copied to `_archive/`, under the day of the run, also when you wrote nothing into it. This is for all of them:
large tables, quoted mails, saved mails, wrong letters, refused texts, a wrong day of a Planner task, and a Planner card
that shows a person by an id. It does not matter where your words are: in the text, in the head of the note, in its title
or inside a tag of a web page. Lines that you added below the end of the text also go to the end of the new note, when
they cannot be taken for a line of the file. They do not stay there for good: the next time that the note is written, for
example because its source changed, they are gone from the note. The copy stays in `_archive/` until a prune deletes that
day of the archive. All other words are only in the copy: take them from there. The report and the screen say how many
notes were copied, and where. The old note of a chat day always goes to `_archive/` when the day changes, as before.

When a repair does not get through on one day, because Microsoft or the disk refuses something or the run is stopped,
its later tries keep your words in the same way.

A run that is stopped, or whose record the disk refuses, can leave a note that no record names. When you write into such
a note, the next run copies it to `_archive/` before it writes it over, in every source.

An ordinary `update` keeps your words too. When something changes at Microsoft 365, ask-marcel-office-sync writes the
note again with the new text. If you wrote in the old note, a copy of it first goes to `_archive/`, under the day of the
run. This holds for every note and for the pages that ask-marcel-office-sync draws, such as `_index.md` and `_board.md`.
The new note does not have your words: take them from the copy, or keep your remarks in a file of your own. The report
and the screen say how many notes were copied, and where.

To see that you wrote in a note, ask-marcel-office-sync keeps a short code of the last text of each note in
`.note-texts.json`, in the folder of each source, in `Picked/`, and in `kb/` for the overall report and the copies in `_archive/`. When this file
does not know a note, or cannot be read, the note is copied before it is written again. So the first changes after an
update from version 0.3.0 make more copies than later ones. A note can also get a second copy when one run writes it two
times, for example a file of a mail that you fetch again with `get`: ask-marcel-office-sync makes a copy when in doubt.
In rare cases such a copy holds only a text of ask-marcel-office-sync itself, and no words of yours.

The files that are not notes are kept in the same way: a Word file, a workbook, a CSV, a PDF, a zip or a picture that
came from Microsoft 365. When you changed one in the copy and ask-marcel-office-sync writes it again, a copy of your file
first goes to `_archive/`, byte for byte. `.note-texts.json` holds a short code of each of these files too. The report and
the screen count them apart from the notes. When the disk refuses the copy, your file stays, and so does its note: the
report names it, and the next run tries it again. A new version of a file in a library still sends the whole old file to
`_archive/`, one time. Your files in Microsoft 365 are never touched.

These copies need room on the disk. After an update from version 0.3.0, no code of a file is known yet. A file gets a copy
then only when other bytes come for it. Microsoft can make the PDF of a presentation with other bytes each time, so such a
PDF can get one copy, also when nobody changed it.

Three things are not covered:

- The tables that ask-marcel-office-sync makes itself, such as `_agenda.jsonl`, get no copy.
- The `_sync-report.md` of a source only grows, so it gets no copy.
- A save of yours can be lost when it comes between the last look of ask-marcel-office-sync at that note and its write.
  This took a few thousandths of a second for one note in our test, and up to three hundredths when a copy was made.
  A slow disk needs longer. On Windows, a note that another program holds open can make it almost one second more.
  Version 0.3.0 has the same moment, only without the time for the copy.

Do not change the values in the head of a note: ask-marcel-office-sync uses some of them to know what a note is of.
A word that you write behind `team_id:` in a post of a Teams channel does no harm in most cases: the team that has the channel in
Microsoft 365 keeps it, and one other post with the right id is enough too. One case is left. When the team is deleted, or you have
no access to it any more, and your word is in each post of the channel, `update` can name a team that Microsoft does not know.
Your word stays until the post is written again, and goes to `_archive/` then.

When the disk does not let ask-marcel-office-sync read the old note, or save the copy of it, the note stays as it is. An
example is a note that is open in another program, or a full disk. The report names it, and the next run tries it again.
A note that cannot be read stays in an ordinary `update` too. When a copy is already in `_archive/` from an earlier day,
no second one is made, except when a prune deletes that one now or still has to: then a new copy comes first. The copy
keeps the day on which it was made, so a prune can delete it sooner after the note is written: fetch your words soon, or
keep a longer time. A prune counts its days from the day on which the run started.

ask-marcel-office-sync gets the pictures of a Word document and of an Excel workbook only. ask-marcel-office-sync keeps a PDF
adjacent to its markdown, and it makes a PDF from a deck. Thus the pictures of a PDF and of a deck are
on the disk in a file that you can open.

The source does not accept the file types of Office 97-2003: `doc`, `xls` and `ppt`. A plain-text
file has no pictures.

A document carries more than the text it shows. Every conversion, in SharePoint, on the attachments
of mails and group posts, and in a zip or a saved mail, also asks for the side channel the rendered body hides: comments and threaded
replies, tracked insertions and deletions, hidden text, external hyperlinks, and a flag for embedded
macros. It arrives as a metadata section under the document's text. Office formats (and their
macro-enabled and template variants) and OpenDocument carry one; on every other kind of file there
is nothing to add and the request changes nothing.

### Who can open a site

Each SharePoint site gets one `_members.md` beside its libraries. The data comes from
`list-sharepoint-site-members`. The page gives:

- The Microsoft 365 group of the site, and the owners and members of that group.
- The SharePoint groups on the document library, with their roles.
- The sharing links on the document library, with their roles.

```markdown
# Who can open Espace Contoso

## Owners

- [Jane Doe](<../../People/Jane Doe.md>) (jane@example.com)

## Members

- Jane Doe (jane@example.com)
- Sam Lee, guest

## SharePoint groups

- Contoso Team Visitors: read
```

Graph does not list the persons in a SharePoint group. Thus the group members are the minimum set
of persons who can open the site. Graph shows a caller who is not a site owner only the grants that
apply to that caller. A file with unique permissions is not in this page.

If the People sync wrote a page for a person, the name links to that page. The links come from
the last People sync, and stay when no later run refreshes the directory. A person without a page at that
time gets a link after the next People sync.

Loop workspaces and OneDrives do not get this page, because they have no Microsoft 365 group. If
Graph does not give the data, the run keeps the old page and continues. If the answer does not
change, the run does not write the page again. If the site gives an empty answer, the run moves
the old page to `_archive/`.

### Time limit of a conversion

ask-marcel-office-sync converts each file in a child process of its own. One file cannot stop the run: a workbook
of millions of cells can take many minutes and a lot of memory to read. When a conversion takes
longer than `--convert-timeout` (default 120 seconds), ask-marcel-office-sync stops the child process. The file then
fails with the reason `the conversion took longer than 120 s and was stopped`, and the other files
continue. When the child process stops on its own, for example because it has no more memory, the
reason gives the exit code and the last line of the error.

This failure is the same as other failures. ask-marcel-office-sync tries the file again on the next run, three runs
in all (see What did not make it in). If a file always needs more time, set a longer limit for one
run:

```bash
ask-marcel-office-sync update --convert-timeout 900
```

The limit applies to the conversion only. The download of a file has its own limit of 5 minutes.
Loop pages, Whiteboard files, and the PDF of a deck come from Microsoft Graph, not from a child
process, so the limit does not apply to them.

### What did not make it in

Anything left behind is named in `_sync-report.md` beside the source it came from, newest run
first: files of a kind this tool does not read, files above the size cap, files locked with a
password, the stubs Office leaves beside an open document, files that could not be read, and files
moved aside because the source no longer has them.

When a source stops part way, for example because the disk is full, `kb/_sync-report.md` also names what
that source could not get before it stopped.

An item that failed (a read, a conversion or a write) is tried again on the next run, three runs
in all. This applies to each source, except to the messages of a chat and to a mail conversation that is not
filed yet, which each run asks for again.
The people directory is an exception too: no update asks for it by itself, so its report tells you to run
`ask-marcel-office-sync --people` again.
After the third run, the report of the source names the item one time, in a list of its own. Then
ask-marcel-office-sync tries the item again when it changes at the source, and one time a day when it can still
arrive. If the try of a day fails, the report of the source names the item again. The report of the whole
run names each item that ask-marcel-office-sync gave up on, on each run.

- A document, or a file of a mail or of a group inbox thread, is tried one time a day when the cause
  can pass: Microsoft 365 was busy or did not answer, the sign-in was not valid, or the disk refused the
  write. A file that ask-marcel-office-sync cannot convert is not tried again until it changes. A damaged Word or
  PowerPoint file is different: for it, the program that converts files gives the same answer as when Microsoft
  365 does not answer. Thus ask-marcel-office-sync tries such a file one time a day.
- Each other item is tried one time a day, whatever the cause. An event that is not in the calendar any more, or
  that is before the kept day, is not tried again.
- A day here is a day in UTC, not one of your time zone. In Shanghai the next try comes with the first run after 08:00.
- The try of a day is one question for each item, with no wait. When Microsoft 365 is busy or does not answer for
  three such items of one source in a row, the run stops these tries for that source. Each document library of a
  site counts for itself. A damaged file does not count here. The next run goes on with the items that wait longest.
- An item that version 0.3.0 gave up is tried again by the first run of a later version, and then one time a
  day. For a document, this is only so when Microsoft 365 was busy or did not answer, the sign-in was not valid,
  or the disk refused the write. Another document waits until it changes. A file of a mail or of a group inbox
  thread is found by its card, which holds the reason. A mail or a post whose list of files, or whose list of
  links, was refused has no card. The first run finds it only when the `problems.jsonl` of that day is still in
  `_runs/`. Else its files come when the thread gets a new message. To get a mail with its files before that,
  use `ask-marcel-office-sync get` with the address of the mail in Outlook on the web.
- Version 0.3.0 read only the first page of the list of files of a mail, a group inbox post or an event. The first run
  of a later version repairs this one time. It reads again each thread that has a mail or a post with 10 files or more,
  with the pictures inside its texts. 10 is the smallest default page that Microsoft documents for mail. The page size
  of these lists is not documented. For an event, it reads the list again when the copy holds at least one file of the
  event, and it reads the files only when one is missing. A picture or a `.zip` that is not in the copy is not missing,
  because an event never keeps one. While Microsoft 365 is busy, one line of the report says how many lists of events
  are not read yet, and the next run asks for these alone. A list that is refused for another reason is named, and
  asked for one time a day. Three cases cannot be known from the copy: a list that was cut before the
  tenth file, a mail whose list held a file that version 0.3.0 left out because its name is a machine id, and an event
  whose first page held only pictures and archives. Their files come when the thread or the
  event changes.

The report names a file of a mail or of a group inbox thread one time when ask-marcel-office-sync gives up on it.

A line of the report gives the cause that Microsoft 365 or ask-marcel-office-sync gave, for example
`invalidRequest`. ask-marcel-office-sync tries each failed item again, so the line does not say that an error is
permanent.

A linked file that you do not have access to is not a failure. Microsoft 365 refuses it with
`accessDenied` (status 403), and your browser shows "You need access". This applies to a file
linked from a mail, from a group inbox thread or from a chat. The report names the file in the
list of files that ask-marcel-office-sync left in place, with the reason `no access`. The note or the card gives
the same reason.

ask-marcel-office-sync does not try such a file again, and the run does not end with exit code 3 for this cause.
To get the file, ask its owner for access. ask-marcel-office-sync reads the file again when the thread
or the day of the chat changes.

In one run, ask-marcel-office-sync tries a call again after a server error or a throttle of Microsoft 365, with a
wait between the tries. A source goes on as long as good answers come between the waits, for hours if it must.
It stops after ten minutes with no good answer (twenty when you can sign in at the computer), or at the third
time that Microsoft 365 asks for a wait of more than five minutes. When a source got no answer at all, the
sources after it stop after two minutes, until Microsoft 365 answers again. With `ASKMARCEL_BINARY_TIMEOUT_MS`
above nine minutes, a source stops one minute after that time and not after ten. The run names it as failed and
goes on with the next source. What is saved stays, and the next run goes on from there. The library cannot read the answer that Microsoft 365 gives for some files,
for example a `.json` file. For such a file, ask-marcel-office-sync does not wait and does not try again in the run.
The cause starts with `the library cannot read this file`. The next run tries the file again.

ask-marcel-office-sync reads some things on each run, for example a profile or a section of a notebook. After three
failed runs, such a thing is still read, but it is not named as a failure again.

If ask-marcel-office-sync cannot read the pictures, the slide render or the scanned pages of a document, it writes
the document without them. The report names the document in the list of failures, and the next run
converts it again, three runs in all. When an edit makes a document too large, or locks it with a
password and it is not a PDF, ask-marcel-office-sync does not convert it. Its line in the report then gives the folder in `_archive/`
that holds its earlier version.

A password is
the one refusal that never becomes readable by trying again, so such a file is left out the way an
unsupported type is, rather than queued afresh on every run. A PDF is kept all the same: of a library, attached to
a mail or to a group inbox post, or linked in a message. Its note says that a password protects it. A `~$Budget.xlsx` sitting beside
`Budget.xlsx` is the same case decided earlier: Office writes it while the workbook is open and it
holds the editor's name rather than the document, so it is named for what it is instead of reaching
the converter, failing as a malformed workbook, and coming back on every run. A run that converted everything writes nothing there, so a nightly sync does not bury
the runs that did leave something behind.

`kb/_sync-report.md`, one level up, holds the same thing for the run as a whole, so twenty sources
do not mean twenty files to open. ask-marcel-office-sync writes it again only when its content changes, the time
aside, so its time is the time of the last run that changed it. It always covers every source: the ones the run touched get their counts and their lists, and every other
source already in `kb/` is named with the date it last ran, so a source that was not rechecked is
never mistaken for one with nothing wrong. A group inbox is named as one, `Northwind Projects 2026
(group inbox)`, because the site of the same name is a separate source with its own section, and
two identical headings would leave a reader guessing which held the documents. A run that left something behind ends with a line on the
terminal saying so and naming the file. Its history is the per-source files; this one is the current
view. A dry run writes neither.
