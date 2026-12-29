# Tasks in the copy: To Do and Planner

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
Outlook wrapper from each link in the notes, as it does in mail (see What a mailbox sync writes).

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
