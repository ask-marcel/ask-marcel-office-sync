# Calendar and people in the copy

### What a calendar sync writes

One file per event as the calendar holds it: a single meeting, a recurring series as one file
carrying its rule in words, an exception to a series as its own file. Expanded occurrences would be
fifty-two identical files for a weekly meeting.

The note of an exception shows its series below its title, with a link: `Part of the series
[Monthly review](<../2026-01-05/Monthly review.md>).` The note of a series shows its exceptions below
`## Exceptions`, each with a link. When a series gets a new exception, or an exception of it goes,
ask-marcel-office-sync writes the series note again in the same run. A link shows an event with no subject as
`event <id>`, as the title of its note does. ask-marcel-office-sync does not write again the note of an exception
that starts before the date from How far back. Such a note can keep a link to a note of the series
that moved to `_archive/`.

```yaml
---
source: https://outlook.office365.com/owa/?itemid=...
subject: Offsite planning
start: "2026-09-12 15:00"
end: "2026-09-12 16:30"
timezone: Asia/Shanghai
organizer: Valerie
attendees:
  - Jane Doe (accepted)
  - Dana Farrow (optional, no answer)
location: Rotterdam, Room 3
online_meeting: https://teams.microsoft.com/l/meetup-join/...
recurrence: every week on Monday, from 2026-01-05 until 2026-12-31
my_response: accepted
event_id: AAMkAGI...
series_id: AAMkAGI...
synced_at: "2026-09-12T14:00:00Z"
---

# Offsite planning

Agenda: ...

## Attachments

- [Venues.xlsx](<Offsite planning.attachments/Venues.xlsx.md>)
```

`event_id` is the Graph id of the event. `series_id` is the Graph id of the series master: the
event itself for a series, the master of an exception, and no line for an event of no series.

Times are in the zone of the knowledge base, and the `timezone:` line names that zone (see Time
zone). An all-day event shows days, not times. The body is the invitation's text with the markup gone.

In calendar notes and mail threads, ask-marcel-office-sync removes the block that Teams, Zoom and Google Meet put in
an invitation. This block contains the meeting link, the `Meeting ID`, the passcode, the dial-in
numbers and the help links. Graph gives the meeting link of a Teams or Skype meeting, and the
calendar note keeps that link in `online_meeting:`. One line `Online meeting: <link>` replaces each
block with a different link, and each block in a mail thread.

ask-marcel-office-sync removes only the blocks that it knows. A Teams or Meet block has the same line of `_` or of
`-::~:~::` at its start and at its end. This line has 40 characters or more. The block contains a
meeting link or a line that starts with `Meeting ID:` or `Conference ID:`. A Zoom block starts at
`Join Zoom Meeting`. It stops at the line `Find your local number`, or at the end of the SIP, H.323
and Skype parts after that line.

ask-marcel-office-sync looks for the end of a block in the 200 lines after its start. If the line
`Online meeting: <link>` must replace a block, and ask-marcel-office-sync finds no meeting link in the block, the
block stays. A passcode that is not in such a block stays.

In the body, the text of each link stays on one line, and a link with no text shows its address.
ask-marcel-office-sync removes the Outlook wrapper from each link, as it does in mail. A picture in the invitation
with a `cid:` reference shows as `\[inline image: <name>\]`, not as a link that goes to no file. A
character reference that HTML cannot show, for example `&#x110000;`, shows as the replacement
character (U+FFFD).

The calendar delta reports what changed and no more, so each event it names is fetched in full. A
reply, a reschedule or a new attendee moves the event's `lastModifiedDateTime`, the delta reports
it, and it is written again, refiled under its new day if the start moved, the old copy going to
`_archive/`. A deleted event goes to `_archive/` too and is named in the report; a cancelled one
stays, marked `cancelled: true`, since a cancelled meeting is still a fact.

When the calendar is read whole and an event of the copy is not in it, ask-marcel-office-sync asks for that event by its id.
If Microsoft 365 does not have it, the event goes to `_archive/`. With any other answer the note stays. An
event before the kept day is not compared.

What an invitation carries lands beside the event as markdown. A Word document, a workbook and a CSV file
that is too large for its note also stay as they came, beside their note, which names them under
`original:`. This is for new events and for events that change. Every other kind is markdown alone, so there
is no PDF the way a mail attachment has. A picture and a `.zip` on an invitation give no text of their own:
each is left out and named in the report as such.
ask-marcel-office-sync also reads an invitation (`.ics`) that an event carried, as it does for a mail. The file
shows the subject, the time, the location, the organizer, the attendees and the other fields of a mailed invitation.
The first run walks the whole calendar and writes the events starting on or after the kept day, and
every recurring series whatever day it began (see How far back). The cursor moves only once every
event the delta reported has landed.

#### The agenda

At each calendar run, ask-marcel-office-sync writes `Calendar/_agenda.jsonl` again. The file has one JSON line for
each occurrence from 7 days before the start of the run to 14 days after it. Each occurrence of a
series has a line of its own. The lines are in the order of their start.

```json
{"event_id":"AAMkAGI...","series_id":"AAMkAGI...","start":"2026-09-14T09:00:00Z","end":"2026-09-14T10:00:00Z","subject":"Weekly sync","my_response":"accepted","cancelled":false,"note":"Calendar/2026-09-07/Weekly sync.md","sensitivity":"normal","show_as":"busy"}
```

- `event_id` is the Graph id of the occurrence. `series_id` is the Graph id of the series master,
  or `null` for an event of no series.
- `start` and `end` are UTC.
- `note` is the note of the event, or of its series for an occurrence, relative to `kb/`. It is
  `null` when `kb/` has no note for it, for example an event before the date from How far back.
- `sensitivity` is the Graph `sensitivity` of the occurrence: `normal`, `personal`, `private` or
  `confidential`. `show_as` is the Graph `showAs`: `free`, `tentative`, `busy`, `oof`,
  `workingElsewhere` or `unknown`. ask-marcel-office-sync writes the text that Graph gives. If Graph gives no value,
  the field is `null`.
- `sensitivity` and `show_as` are the last fields of the line. An agenda from an earlier version of
  ask-marcel-office-sync does not have them. The next calendar run writes the full file again, with the two fields.
- A change of `sensitivity` or of `show_as` gives no change row.
- An occurrence that changed or that was cancelled since the last agenda gives a change row (see What
  changed in each run).
- If ask-marcel-office-sync cannot read the occurrences, it keeps the earlier file, and the `_sync-report.md` of the
  calendar names `_agenda.jsonl` as failed. A dry run writes no agenda.

If ask-marcel-office-sync cannot convert or write an attachment that is not a picture, the report shows the
attachment as failed. While the event keeps its day and its subject, ask-marcel-office-sync keeps the last file of
that attachment and the link to it. If the day or the subject changes, that file goes to
`_archive/`. The next runs write the event again, for a maximum of three runs. If ask-marcel-office-sync cannot get
the list of attachments, it keeps all the attachment files of the event.

#### Who is in each meeting

The note of a meeting shows names only, and two people can have one name. So each calendar run also keeps
`Calendar/_meta/people.jsonl`, with the addresses that Microsoft gives. No extra call to Microsoft is made for it. The file has one
JSON line for each event with a note, in the order of their start:

```json
{"event_id":"AAMkAGI...","series_id":null,"series":false,"start":"2026-09-14T09:00:00Z","cancelled":false,"response":"accepted","organizer":{"name":"Jane Doe","email":"jane@example.com"},"attendees":[{"name":"Sam Lee","email":"sam@example.org"}]}
```
