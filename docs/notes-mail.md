# Mail in the copy

### What a mailbox sync writes

```
kb/
  Mailbox/
    .sync-state.json                what every conversation produced
    _sync-report.md                 what did not make it in, and why
    _index.md                       every thread, the newest message first
    _inline/                        pictures pasted into messages, stored once for the mailbox
                                    and named by content, since one signature logo rides on
                                    every message its sender ever wrote
    threads/2026-05-12-ca0df2c95a-contrat-contoso/    the day it began, its id, what it is about
      contrat-contoso.md                             the whole conversation, oldest message first
      _attachments/Contrat.docx                      a file a message carried, under its own name
      _attachments/Contrat.docx.md                   its card: who sent it, when, and its text
      _linked/Rapport.docx                           a SharePoint file a message pointed at
      _linked/Rapport.docx.md                        its card: the address, the version, its text
    _meta/threads.jsonl                              one line per thread, for querying
    _meta/messages.jsonl                             one line per message, for search
    _meta/attachments.jsonl                          one line per stored file, by content address
    _meta/links.jsonl                                one line per document pointed at
```

The `_index.md` file of the mailbox lists each thread, with the thread that has the newest message at
the top. Each line shows the day of that message, the subject as a link, and the sender of that
message. In `_meta/threads.jsonl`, `first_message` and `last_message` give the time of the first
message and of the last message of each thread.

Each message in a thread note starts with a heading, one line of data and one line of ids:

```
## 2026-05-12 11:31 — Jane Doe to Valerie FAIRBANKS; cc Li Wei

from jane@contoso.com · to valerie@contoso.com · cc li.wei@northwind.example · folder Inbox · unread · flag open · importance high · categories Blue category

message_id `AAMkAGI2...` · internet_message_id `<AM0PR04MB6f21@contoso.com>` · web_link `https://outlook.office365.com/owa/?ItemID=...`
```

The heading gives the time in the zone of the knowledge base, the sender, the names in To and the
names in Cc. A message with no name in To and in Cc gets `to (no visible recipients)`, for example a
notice sent with Bcc. A post in a group inbox has no To and no Cc. Thus its heading gives only the
sender.

The line of data gives the addresses, the folder of the message, the flag (`open` or `complete`),
the importance and the categories. It has only the parts that have a value, and it shows the
importance only when it is high or low. For a draft, the line has `not sent` after the folder. For
a message that you did not read, the line has `unread` after the folder. A message that you read has
no word for its read state.
ask-marcel-office-sync does not know the name of a subfolder of Outbox. Thus a message in such a subfolder has no
folder in its line.

The line of ids gives the Graph id of the message (`message_id`), its RFC `Message-ID`
(`internet_message_id`) and the address that opens it in Outlook on the web (`web_link`). The
`Message-ID` does not change when the message moves to a different folder. The Graph id changes. A
post in a group inbox has no line of ids.

#### The quoted part of a message

ask-marcel-office-sync keeps the quoted part of each message: the reply chain or the forwarded mail below the text
of the sender. The section of the message gives the text of the sender first. Then it gives this
line, alone on its line, and then the quoted part:

```
<!-- ask-marcel-office-sync:quoted-part -->
```

The marker line is an HTML comment, so a Markdown viewer does not show it. A message with no quoted
part has no marker line, and its section is the same as before this change.

The quoted part has no blank lines at its start and at its end. Each line of the quoted part that
starts with `#` gets `> ` (a `>` and one space) at its start. Thus no line of the quoted part looks
like the `## ` heading of a message. ask-marcel-office-sync does not change the other lines of the quoted part. Thus
the quoted part keeps its `**From:**` and `**Sent:**` lines, and its Outlook links.

A forward with no text of its own gives its heading and its line of data, then the marker line, then
the forwarded mail. A picture in the quoted part is shown in the same way as a picture in the text of
the sender. The files of the message, and a picture that the text does not show, come after the text
of the sender, before the marker line. ask-marcel-office-sync follows only the SharePoint links in the text of the
sender. A link that is only in the quoted part gives no file in `_linked/`.

A quoted part can hold the text of an earlier message of the same thread. Thus a note can give the
same text two times. A post in a group inbox has the same form.

`_meta/messages.jsonl` has one line for each message of each thread, in the sequence of the time of
the messages. Each run writes the file again from the state. The fields are:

| Field | Value |
|---|---|
| `date`, `time` | The day and the time (`HH:MM`) of the message, in the zone of the knowledge base. |
| `utc` | The time of the message in UTC, as Graph gives it. |
| `direction` | `draft` for a draft. `sent` when the sender address is the mail address or the sign-in name of your mailbox. Else `received`. |
| `from`, `from_email` | The name and the address of the sender. |
| `to`, `to_emails`, `cc`, `cc_emails` | The names and the addresses in To and in Cc. |
| `subject` | The subject of the message. |
| `folder` | The name of the folder of the message. It is empty when ask-marcel-office-sync does not know the folder. |
| `folder_role` | `deleted` for a message in Deleted Items or in a folder inside it, `junk` for the same with Junk Email, else empty. It does not depend on the language of the mailbox. ask-marcel-office-sync learns which folder is Deleted Items from a message directly in it. Until a sync finds one there, for example while Deleted Items is empty or holds only folders, no line has the field. The same holds when Junk Email could not be read and no earlier sync gave the roles. Thus a line with no `folder_role` field does not say if the message is deleted: use `folder`. While Junk Email never had a message directly in it, the messages in its folders have an empty role. |
| `flag` | `open`, `complete`, or empty for no flag. |
| `categories`, `importance` | The categories of the message, and `low`, `normal` or `high`. |
| `attachments`, `linked_files` | The names of the files that the message carried, and of the SharePoint files that it links to. |
| `preview` | The first words of the message, on one line. |
| `note` | The path of the thread note from `kb/`. |
| `position` | The place of the message in its thread, for example `2/5`. |
| `thread_id`, `message_id`, `internet_message_id` | The thread id, the Graph id and the RFC `Message-ID`. |
| `is_read` | `true` when you read the message, `false` when you did not. `null` when ask-marcel-office-sync does not know yet: see below. |
| `web_link` | The address that opens the message in Outlook on the web. Empty when ask-marcel-office-sync does not know it yet. |
| `quoted_words` | The last field. The number of words in the quoted part of the message, without the `> ` marks. `0` when the message has no quoted part. A line with no `quoted_words` field is a line that ask-marcel-office-sync cannot give a number for yet: see below. |

ask-marcel-office-sync wrote the threads of an earlier version with no read state and no `web_link`. A message of
such a thread has `is_read: null` and an empty `web_link` until ask-marcel-office-sync writes its thread again.
A message that ask-marcel-office-sync did not read again since the quoted part was kept has no `quoted_words` field.
ask-marcel-office-sync never writes `0` for such a message.

For example, this PowerShell command shows the mail that you received on the day before today:

```powershell
Get-Content kb/Mailbox/_meta/messages.jsonl -Encoding UTF8 | ConvertFrom-Json |
  Where-Object { $_.date -eq (Get-Date).AddDays(-1).ToString('yyyy-MM-dd') -and $_.direction -eq 'received' } |
  Format-Table time, from, subject, folder
```

ask-marcel-office-sync writes a thread again when the thread gets a new message. It also writes a thread again when
a message of the thread gets a new flag, category, importance or folder, when you read a message or
mark it as unread, and when you change the text of a draft. When a folder gets a new name, ask-marcel-office-sync
writes again each thread with a message in that folder. When you only open a message that you read
before, ask-marcel-office-sync does not write its thread again.

The first run after the upgrade to the version that keeps the quoted part writes each thread note
again one time. This also applies to a thread with no new message. This write adds the quoted part
of each message. The run gives no row in the change file for this, because no message changed. The
key of each message in `messages.jsonl` stays the same, and each line gets `quoted_words`. The time
of each note file changes. A thread that ran out of tries stays as it is. For each thread, the run
reads its messages (1 call to Microsoft 365). For each message, it reads the body (1 call), and the
list of files when the message carries a file or a picture (1 call). Thus the run makes at most 2
calls for each message and 1 for each thread. ask-marcel-office-sync does not convert again a file that the thread
already holds.

ask-marcel-office-sync does not read Outbox for changes. Thus a new flag on a message in that folder does not
write its thread again.

When a message is deleted, or moved out of a folder that ask-marcel-office-sync reads, the next run writes its
thread again. A message that you move to Deleted Items stays in the note, and its line names Deleted
Items. A message that the mailbox no longer holds goes out of the note. When you delete a message
from Deleted Items, the next run writes its thread again without it.

When ask-marcel-office-sync writes a thread again, each file that the thread no longer holds goes to
`kb/_archive/<day of the run>/`, at the path that it had in `kb/`. An example is the attachment of a
deleted message. The report names each file with `no longer in the thread`. When the mailbox holds
no message of a thread, the note and all the files of the thread go to `_archive/` together. The
report names the note with `no message left at the source`.

When ask-marcel-office-sync cannot read a file that a thread holds, it keeps that file and its card as they are.
This also applies to all the files of a message when ask-marcel-office-sync cannot read the list of its files. The
report names the failure, and the next run writes the thread again. ask-marcel-office-sync moves the other files
that the thread no longer holds as usual.

ask-marcel-office-sync can fail to move a file, for example a file that is open on Windows. Such a file stays in the
thread, and the next write of the thread tries again. When the note of a thread with no message
cannot move, ask-marcel-office-sync keeps the thread. It tries again on the next run, three times in all. When the
note moves but a different file of the thread does not move, ask-marcel-office-sync writes the path of that file in
`kb/.sync-aside.json`. At the start of each run, ask-marcel-office-sync tries again to move that file.

Each file in a thread keeps the name that it got first, also a file with only a card, and also a
linked document. A new file does not get the name of a file that the thread holds. This rule also
applies after a message before it goes, and after a message moves to another folder. The note also
keeps its first name. When the state file is missing, ask-marcel-office-sync finds the folder of each thread by the
id in the name of the folder.
