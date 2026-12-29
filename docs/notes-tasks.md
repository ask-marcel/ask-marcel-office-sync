# Tasks in the copy: To Do and Planner

The front page is the [README](../README.md), and all pages are in [this list](README.md).

### What a To Do sync writes

One markdown file per task. ask-marcel-office-sync files each task under the day that it is due, or under `undated/`
if it has no due day:

```yaml
---
source: To Do - Tasks
list: Tasks
status: completed
importance: high
due: "2026-09-12"
completed: "2026-09-08"
created: "2026-08-01T09:00:00Z"
last_modified: "2026-09-08T16:20:11Z"
categories:
  - Work
task_id: AAMkAGI...
list_id: AAMkAGI...
synced_at: "2026-09-09T14:00:00Z"
---

# Book the venue

Ask for the September rate.

## Steps

- [x] Shortlist three
- [ ] Call them

## Links

- [Contract draft](https://tenant.sharepoint.com/sites/X/Contract.docx)
```

The `due` and `completed` days are the same days that To Do shows, also when the knowledge base keeps
another zone than yours, for example the UTC of a server. Microsoft 365 gives such a day as the
midnight that starts it, and ask-marcel-office-sync finds the day from that midnight. The next update of a
knowledge base that holds a wrong day corrects the note and moves it to the folder of its day.

There is one limit. In a zone 13 or 14 hours before UTC, for example `Pacific/Auckland` in summer,
the knowledge base must keep that zone.

`task_id` is the Graph id of the task, and `list_id` is the Graph id of its list.

Completed tasks land alongside the open ones, each marked with its status and the day it was
finished. A knowledge base is for remembering what was decided, and most of that is in work already
done; a sync that kept only the open tasks would delete a task from `kb/` at the moment it stopped
being a plan and became a fact.

When you flag a mail, To Do keeps the text of the mail as the notes of the task. ask-marcel-office-sync removes the
Outlook wrapper from each link in the notes, as it does in mail (see [What a mailbox sync writes](notes-mail.md#what-a-mailbox-sync-writes)).

An ordinary task says nothing about its importance, so the word only appears where it means
something. A task with no notes, no steps and nothing linked carries none of those headings rather
than empty ones.

An edit that keeps the due day writes the task at the same path. Before the write, ask-marcel-office-sync moves the
earlier version to `_archive/<day of the run>/`. A new due day moves the task to the folder of that
day, and the earlier version goes to `_archive/` too. A task that you delete in To Do goes to
`_archive/`, and the `_sync-report.md` of the list names it.

The `_index.md` file of each list shows the tasks in three groups:

1. The open tasks by due day, with the nearest day first.
2. The open tasks with no due day.
3. The completed tasks, with the latest at the top.

Each line shows the day, the title as a link, and the status of an open task.

After `--todo-lists all`, or after `all` in the picker, each `update` lists To Do again:

- A list that you made since the last run is synced.
- A list that you deleted puts its notes under `_archive/`.
- A list with a new name keeps its folder in `kb/`.
- A second list with the name of another one gets a folder of its own.

The choice is `"todoLists": "all"` in `kb/.sync-settings.json`. Remove that line to stay with the lists
that `kb/` holds. For a knowledge base made before this version, give the option one time:

```bash
ask-marcel-office-sync update --todo-lists all
```

The other `all` options, for example `--teams all`, take what exists at that run. A later `update` does
not add a new team, group, site, notebook or plan: run the option again. `--chats all` does follow new chats.

Each list is read whole every run. To Do does have a delta endpoint, but it answers with a task's
own fields and leaves out its steps and its linked resources, which are navigation properties and
have to be expanded; one paged read that expands both costs less than a delta plus a fetch per
changed task, and it is also what makes a deleted task visible, by its absence, on every run rather
than on the single run a delta reports its removal.

### What a Planner sync writes

One file per task under the bucket it sits in, since a plan is a board and the lanes are how a
person reads it, plus `_board.md`, the whole plan as one table:

```yaml
---
source: https://planner.cloud.microsoft/webui/plan/<plan>/view/board/task/<task>
plan: Offsite 2026
bucket: To do
progress: in progress
priority: urgent
labels:
  - Waiting on client
assigned_to:
  - Jane Doe
  - Sam Lee
start: "2026-09-01"
due: "2026-09-30"
created: "2026-08-20T09:12:00Z"
created_by: Jane Doe
task_id: <task>
plan_id: <plan>
bucket_id: <bucket>
synced_at: "2026-09-12T14:00:00Z"
---

# Book the venue

Three rooms, one with a projector.

## Checklist

- [x] Ask for a quote
- [ ] Sign the contract

## References

- [venues.xlsx](<https://contoso.sharepoint.com/sites/x/Shared Documents/venues.xlsx>)
```

`task_id`, `plan_id` and `bucket_id` are the Graph ids of the task, of its plan and of its bucket.
The id of a task stays the same when the task moves to a different bucket.

Progress is Planner's three words, priority its four bands (`medium` left unsaid, being the
default), dates are days, and assignees are named through one directory read per person per day. The
`start` and `due` days are the days that Planner shows. The `completed` day is the day on which the task
was completed in the zone of the knowledge base (see [Time zone](run.md#time-zone)). The next update of a knowledge base that
holds a wrong day corrects the note.
Labels are named from the plan's details, read once a plan per run, on the page and in the board's
last column; a label nobody named is a colour in Planner and is left out rather than shown as
`category3`, and renaming one rewrites the pages that carry it. The details come through
`get-planner-plan-details`.

When Microsoft 365 refuses the name of a person or the names of the labels, the plan still syncs, with
the names of an earlier run. If no run could read them before, the card shows the id of the person, or
goes without its labels, and the report names it as failed. After three runs, a run asks for such a name
one time a day, with no wait. The card is written again when the name comes.

The plans offered are the ones Graph lists for you and those of every group you belong to, one
call per group through `list-group-planner-plans`. On the tenant this was built against your own
listing answers nothing and the groups hold the plans, so the group route is the one that fills
the picker. Both commands arrived in `ask-marcel-office-cli` 2.8.0
([docs/request-group-planner-plans.md](request-group-planner-plans.md)). `--plan <id>` reaches
one plan without the picker, the id being what the address bar shows.

Tasks have no delta, so every run lists the buckets and the tasks again. A task is rewritten when it or its details
changed or its page belongs under another lane now, put aside when it left the plan, and the board is drawn again
whenever any page was.

The details of a task (its description, its checklist and its links) cost one call each. A run reads them when the card
changed: its etag, whether it has a description, the number of its checklist items, of the open ones, or of its links.
A change of a text in the details alone can leave the card as it is. So the first run of each day, in the zone of
the knowledge base, reads the details of every task once: such a change can come up to one day late. A run that is
stopped, or that Microsoft refuses a task, leaves what it did not read to the next run. The run then says how many tasks it read
for the day, and for how many of them the text had changed and the card did not show it, all plans together:

```text
cards: 1000 read again for the day, 3 with a change that the card did not show
```

An update reads the title of each plan by its id. When you rename a plan, ask-marcel-office-sync writes its pages
and its board in the folder of the new title. Then it moves the pages from the folder of the title
before the change to `_archive/`. It also moves the state, the cursor, the board and the report of
that folder. If only the letter case of the title changes, the plan stays in its folder.

If the folder of the new title has a different plan, ask-marcel-office-sync stops the plan with an error. If ask-marcel-office-sync
cannot read the state in that folder, it stops the plan with the cause of the error.

If a different plan has the folder, give one of the two plans a different title.
