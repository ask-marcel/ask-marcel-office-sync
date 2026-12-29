# Teams in the copy: channels and chats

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
If a run was stopped by force, or the disk refused a write, a file can be left or be missing: see [Re-running](#re-running).
ask-marcel-office-sync names a post by its subject. Most posts have no subject, and then ask-marcel-office-sync names the post by
its first line.

The `_index.md` file of each channel lists the posts, with the latest activity at the top. Each line
shows the day of that activity, the title as a link, and the author.

`post_id` and `reply_ids` are the ids that the rows of the change file name. `reply_ids` lists the
replies that a reader sees, oldest first, and leaves out a deleted reply.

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
