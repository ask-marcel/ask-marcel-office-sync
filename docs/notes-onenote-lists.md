# OneNote and SharePoint lists in the copy

The front page is the [README](../README.md), and all pages are in [this list](README.md).

### What a OneNote sync writes

One file per page, under the notebook's own structure rather than under a day, since a page is a
place and not a moment:

```yaml
---
source: https://tenant.sharepoint.com/sites/lead/SiteAssets/Notebook#Kick-off
notebook: Northwind Leadership Notebook
section: Meetings
group: "2026"
title: Kick-off
page_id: 1-39f...
section_id: 1-4b7...
notebook_id: 1-a12...
created: "2026-08-01T09:00:00Z"
last_modified: "2026-09-01T10:00:00Z"
synced_at: "2026-09-12T14:00:00Z"
---

# Kick-off

Agenda ...
```

`page_id`, `section_id` and `notebook_id` are the Graph ids of the page, of its section and of its
notebook. The id of the page stays the same when the page gets a new title or moves to a different
section. The first run of a notebook after an upgrade adds the ids to the notes on disk with no
read of the pages.

The pictures of a page in **your own** notebooks are in the note, inside its text. When Microsoft 365
does not give one, the note keeps its address and says under the title "Not all pictures of this page
are in this note", with the number of pictures and why. A page with a picture that was refused is named as
failed, and the next runs ask for it again: three tries, then one time a day until it arrives. After three days
on which the answer was "no access" or "not found", or if the reason is not known, only a change of the page
starts new tries. A note is not replaced by a reading of the same page that has fewer pictures. A picture larger than 2 MB, or of a kind that is
not kept, is no failure.

The pictures of a page in a notebook of a **site** are never fetched. The note has a link in place of each
picture, and you see the picture in OneNote.

The notebooks offered are your own and those of every site the picker knows, one call per site
made side by side; a site that refuses OneNote reads (a tenant past OneNote's item limit answers
every read with a refusal) costs its own notebooks and not the listing. Two notebooks can carry one
name, since every site's default notebook is named after the site, and the second to be synced
takes an id-suffixed folder the way two sites sharing a name do.

Pages have no delta, so every run lists every section and every page again and rewrites a page
only when its `lastModifiedDateTime` moved; a page renamed or moved between sections is written
afresh and the old copy goes to `_archive/`, and a page gone from the notebook goes there too and is
named in the report. A section whose pages cannot be listed keeps its pages on disk as they are.

When you rename a section or a section group, ask-marcel-office-sync writes each page of it again in the folder of
the new name. Then it moves the copy of the page from before the change to `_archive/`. A page that
ask-marcel-office-sync stopped after three runs stays where it is. An update also finds a notebook in an id-suffixed
folder by its id.

A page of your own notebooks renders through the library, pictures embedded. A page of a site
notebook is answered as HTML only, with no renderer in the library for it, so its text is read out
here the way a calendar event's body is, and a picture in it reads as a link to a Graph resource
that needs a sign-in to open. Both are gaps in the library rather than here.

ask-marcel-office-sync does not copy the sections inside a section group, in your own notebooks and in those of a
site. It reads only the sections that are directly in the notebook, and the report does not name the others.

### What a SharePoint lists sync writes

One file per list, the whole list as one markdown table, since a tracker is read as a table and
not one row at a time:

```yaml
---
source: https://tenant.sharepoint.com/sites/contoso/Lists/Projects
site: Espace Contoso
list: Projects
list_id: 4f1c...
site_id: tenant.sharepoint.com,8a2...
description: Every project we run
rows: 2
last_modified: "2026-09-11T10:00:00Z"
synced_at: "2026-09-12T14:00:00Z"
---

# Projects

Every project we run

| Title | Status | Owners | Sponsor |
|---|---|---|---|
| Falcon | Open | Jane Doe | #12 |
| Eagle | Done |  |  |
```

`list_id` and `site_id` are the Graph ids of the list and of its site. The id of the list stays the
same when the list gets a new name. The first run of the lists of a site after an upgrade adds the
ids to the tables on disk and writes no table again for this.

Every site in the picker is offered for its lists, under its own heading and apart from the same
site's libraries, which are the drive sync's business: a document library is a list in Graph's
eyes and is passed over here, as are the hidden lists SharePoint keeps for itself. What is taken
is the kind a person makes and fills in (a custom list, a task or issue tracker, a calendar of
events, contacts, links, announcements, a survey).

`--lists all` takes the lists of each SharePoint site that you can read: the same sites as
`--sites all`, with no Loop workspace and no OneDrive. If the lists of one site fail, ask-marcel-office-sync shows
the site, counts it as failed in the report, and continues with the next site. A sign-in that is
not valid stops the run. Each site gets its own state, so `update` syncs the lists of each site
again. A site that you get access to later is not added: run `--lists all` again to add it.

The columns are the ones a person sees on the list: the title, and whatever is neither hidden nor
read-only, so SharePoint's own bookkeeping (a colour tag, a compliance id, who edited last) stays
out. A date reads as its day, a flag as yes or no, a person or a lookup by name, a link as a link.
A column holding one person or one lookup is answered by Graph as an id alone, shown as `#12`,
since the name is not in the row; a column holding several is answered by name.

Lists have no delta, so every run reads every list again and rewrites a table only when a row's
`lastModifiedDateTime` moved, a row came or went, or the columns changed. A list renamed is written
afresh and the old table goes to `_archive/`, a list gone from the site goes there too and is named
in the report, and a list whose rows cannot be read keeps its table on disk as it was.
ask-marcel-office-sync also writes a list again when you change only its name.
