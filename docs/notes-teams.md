# Teams in the copy: channels and chats

The front page is the [README](../README.md), and all pages are in [this list](README.md).

### What a Teams sync writes

A Team is chosen the way a site is, and then asked which of its channels to take the way a site is
asked about its libraries. Each channel gets a folder, and each root post in it one markdown file:

```yaml
---
source: https://teams.microsoft.com/l/message/19%3Aabc%40thread.tacv2/1757491200000
team: Northwind Leadership
channel: General
subject: Venue for the offsite
author: Jane Doe
created: "2026-09-10T08:00:00Z"
last_modified: "2026-09-10T09:30:00Z"
team_id: team-1
channel_id: "19:abc@thread.tacv2"
post_id: "1757491200000"
reply_ids:
  - "1757493000000"
synced_at: "2026-09-11T14:00:00Z"
---

### 2026-09-10 08:00 · Jane Doe

**Venue for the offsite**

Three options, see below.

> **Dana Farrow · 2026-09-10 09:30**
> The second one.
```

The thread under the front matter is rendered by the library itself, the way a mail
message is: the Teams HTML converted, @mentions flattened to their names, attachment placeholders
resolved to links, each reply quoted beneath the post oldest first, with `_(edited)_`,
`_message deleted_` and `_reactions: 👍 2_` markers where they apply. A picture pasted into a post
is not fetched: `[image: a picture is in this post, open it in Teams]` stands in its place.

ask-marcel-office-sync files a post under the day of the first post, which the id of the post also holds. A reply
moves the `lastModifiedDateTime` of the root post, so ask-marcel-office-sync writes the whole thread again at the
same path. Before the write, ask-marcel-office-sync moves the earlier version to `_archive/<day of the run>/`. A post
that you delete in Teams goes to `_archive/` too, and the `_sync-report.md` of the team names it.
When a channel is read whole and a post of the copy is not in it, ask-marcel-office-sync asks Teams for that post, and moves it
only if Teams says that it was deleted or does not have it. A whole read goes back eight months at most, so
an older post is not compared.
If Teams answers that you have no access to the post (HTTP 403), that does not say that it was deleted, and its note stays.
If a run was stopped by force, or the disk refused a note, and a file was left that no item has any more, see [Re-running](re-running.md#re-running).
ask-marcel-office-sync names a post by its subject. Most posts have no subject, and then ask-marcel-office-sync names the post by
its first line.

The `_index.md` file of each channel lists the posts, with the latest activity at the top. Each line
shows the day of that activity, the title as a link, and the author.

`post_id` and `reply_ids` are the ids that the rows of the change file name. `reply_ids` lists the
replies that a reader sees, oldest first, and leaves out a deleted reply.

A post that takes longer than one minute to convert, in tables in tables for example, gets its plain text with its replies, and a line at its
top that says so. The report names it under what was left out. It is tried again after one week, and at once with a new version of the
library that converts. For that try the channel is read one time from its start.

A post whose replies Microsoft 365 refused is not written: the report names it as failed, the next run asks for it
again, and the note from before stays as it is. A note holds the 500 newest replies of a post at most. When there are
more, its last line says so, the report names the post, and `reply_ids` has only the replies of the note.

Each channel keeps a delta cursor of its own, so a re-run asks Graph only for what changed. The delta
holds the replies of each post. The first run after an upgrade from a version that read the delta
without the replies reads each channel again from the start, one time. It writes no post that did
not change. The
cursor moves only once every post the delta reported has landed: a post that would not render is
named in the report, and the channel re-reads its delta next run to try it again, skipping by
`lastModifiedDateTime` everything that already landed.

Graph does not give the posts of some channels, and answers `Parameter 'DeltaToken' not supported`.
The `_sync-report.md` of the team then names that channel as failed, and ask-marcel-office-sync keeps no cursor for
it. The other channels and sources continue, and the run ends with exit code 3. The next run tries
that channel again. Only an expired sign-in stops the run.

If Graph refuses the posts of a channel with status 403, you do not have access to that channel.
The report names the channel in the list of items that ask-marcel-office-sync left in place, with the reason
`no access`. This is not a failure, and the run does not end with exit code 3 for this cause. Each
run sends one request for that channel again. A channel that you chose and that was never copied is different:
it counts as missing until Graph refused it with 403 on three different days.

Only the channels of Teams you are a member of are offered, and only their standard, private and
shared channels as Graph lists them. Teams chats (one-to-one, group and meeting chats) are a
different source: see What a Teams chats sync writes.

### What a Teams chats sync writes

Your Teams chats are one source, as your mailbox is. Press `h` at the picker, or use `--chats all`,
to follow each chat: one-to-one chats, group chats and the chats of meetings. Use `--chat <name>` to
follow one chat. The name is the topic of the chat, the name of a person in it, or its id. If the
name agrees with more than one chat, ask-marcel-office-sync stops and shows the chats that agree. ask-marcel-office-sync keeps the
list of followed chats in `kb/Chats/.sync-state.json`, and `update` refreshes those chats.

Each chat has a folder. The folder has the name of the topic, the title of the meeting, or the names
of the other people in the chat. The folder name does not change when you rename the chat, and the
`_index.md` files show the new name. Each day of a chat is one markdown file:

```yaml
---
source: https://teams.microsoft.com/l/message/19%3Aabc%40thread.v2/1794536130123
chat: Budget review
kind: group
members:
  - Jane Doe
  - Li Wei
day: "2026-11-13"
messages: 2
synced_at: "2026-11-14T01:00:00Z"
---

# Budget review, 2026-11-13

### 10:15 · Jane Doe

Here is the budget.

- [Budget.xlsx](2026-11-13/_linked/Budget.xlsx.md)

### 10:20 · Li Wei

Look: ![picture](2026-11-13/_inline/1794536430123-1.png)
```

The day and the hour of a message are in the zone of the knowledge base (see [Time zone](run.md#time-zone)). ask-marcel-office-sync does
not write the entries that Teams adds (a call, a member added, a topic change). A chat that has only
these entries gets no file.

A file shared in a chat is in the OneDrive of the person who sent it, or in SharePoint. ask-marcel-office-sync
downloads it and converts it as it does for a file linked from a mail: the original, its text and a
card go in `<day>/_linked/`, and the note links to the card. A file that ask-marcel-office-sync cannot get is named in
the note and in `kb/Chats/_sync-report.md`, and the note is written. A file that you do not have
access to is named with the reason `no access`, and ask-marcel-office-sync does not try the chat again for it.

If Teams refuses the messages of a full chat with status 403, you do not have access to that chat.
An example is a meeting chat that you are not in. The report names the chat in the list of items that
ask-marcel-office-sync left in place, with the reason `no access`. This is not a failure, and the run does not end
with exit code 3 for this cause. Each run sends one request for that chat again.

The text of a message is markdown. A reply that quotes a message shows the quote as a markdown
quote, and bold text, lists, tables and code keep their format. ask-marcel-office-sync converts the messages of one
chat together, in one conversion for each read. If the conversion fails or takes too long, the
messages of that read keep their words, links and line breaks, with no other format.

A picture pasted in a message is saved in `<day>/_inline/`, and the note shows it at its position.
A picture that does not download is named in the report.

ask-marcel-office-sync tries a chat with a file or a picture that did not arrive again on the next run, three runs
in all for the same last message. Then the report names it as given up, and ask-marcel-office-sync tries it one time a
day, or when the chat gets a new message.

A chat whose messages Teams does not give is different: ask-marcel-office-sync never gives it up. Examples of the
cause are too many requests, no answer, or a sign-in that is not valid. Each run asks for the chat again and
names it as failed, and ends with exit code 3, until Teams gives the messages. No new message is
necessary for this. When two runs in a row could not read a chat, the next runs start with one request for it, without the usual
wait, so that such a chat does not make each run slow. When Teams answers that request, the run reads the chat
with the usual waits, so a long chat arrives too.

Each run reads the list of your chats. It reads the messages only of a chat with a new last message,
from the day before the last day that it filed. If Teams gives a message late, with a time on that day
before (or, west of UTC, in the evening of the day before that one), ask-marcel-office-sync reads the chat again from one day earlier and writes the note of the day with the message. Before ask-marcel-office-sync writes the note of a day again, it
moves the earlier version to `_archive/<day of the run>/`. A day whose messages are all deleted goes
to `_archive/` too.

Limits:

- Teams gives chat messages only through an internal service, not Microsoft Graph, and this service
  can change. `ask-marcel-office-auth login` gets the tokens of this service when it gets the token
  of Graph. If the service refuses the sign-in, only the chats fail: the report names them, the other
  sources continue, and the run ends with exit code 3. When a new sign-in can correct the error, the
  message tells you to run `ask-marcel-office-auth login`. Then run ask-marcel-office-sync again.
- ask-marcel-office-sync does not see an edit or a deletion of a message in a day before the last filed day of its
  chat.
- When Teams gives a message late, with a time before the last message of its chat, ask-marcel-office-sync files it
  only when the chat gets its next new message.
- ask-marcel-office-sync does not file a message that Teams gives late, with a time more than one day before the last
  filed day of its chat, counted in UTC. An example is old chats that an administrator imports into
  a chat that ask-marcel-office-sync follows already.
- A pasted picture is at most 800 pixels on its long side, because the library downloads the small
  view that Teams makes (see `docs/request-teams-chat-library.md`).
- The `--since` day is counted in UTC for a chat, as for mail. To write the note of that day again, ask-marcel-office-sync reads
  the chat from the day before it. It files nothing from before the `--since` day.

#### Who is in each chat

Each run of the chats also keeps `Chats/_meta/people.jsonl`, with the addresses that Teams gives. No extra call is made for it. The
file has one JSON line for each chat in the copy that Teams listed since the file is kept:

```json
{"chat_id":"19:aaa111@thread.v2","kind":"group","folder":"Budget review","last_message":"2026-11-13T09:00:00Z","days":["2026-11-12","2026-11-13"],"members":[{"id":"0000-jane","name":"Jane Doe","email":"jane@example.com"}]}
```

- `kind` is `oneOnOne`, `group` or `meeting`. `folder` is the folder of the chat in `Chats/`.
- `days` are the days that have a note, as `YYYY-MM-DD`, in the same time zone as the notes. `last_message` is UTC.
- `members` are the others in the chat, without you. An `id`, a `name` or an `email` that Teams does not give is empty text.
- A chat that you did not choose has no line. The first `update` after version 0.4.0 writes the lines for an older copy.
- A chat that Teams does not list any more keeps the people of its last line. A chat of the copy that Teams did not list since
  this file is kept has no line.
