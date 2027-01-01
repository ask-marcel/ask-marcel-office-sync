# The file of the mail that you left out

This document is the contract of `kb/.left-out.json`. A caller reads it to know of which senders and
conversations the copy gets no text. What the command does is in
[Mail in the copy](notes-mail.md#leave-out-a-sender-or-a-conversation). If you add a field or a value, change
this document in the same commit.

Only `ask-marcel-office-sync leave-out` writes this file. Do not change it. It writes the file in one step, and
holds `kb/.left-out.lock` while it reads and writes it. So two such commands at the same moment both keep their
entry. This lock is not the one of an update: the command also works while an update runs. When another
`leave-out` holds the lock for more than five seconds, the command changes nothing and stops with exit code 4.
A lock that another computer or container left can make the command wait for up to five minutes, and it says so on the
screen.

## The form

```json
{
  "version": 1,
  "left_out": [
    { "kind": "sender", "address": "wiki@contoso.com", "since": "2027-01-01" },
    { "kind": "conversation", "thread_id": "ca0df2c95a", "subject": "Weekly numbers", "since": "2027-01-01" }
  ]
}
```

| Field | Value |
|---|---|
| `kind` | `sender` or `conversation`. |
| `address` | The address of the sender, in small letters. Only this same address counts (see Mail in the copy). Only for `sender`. |
| `thread_id` | The id of the thread, as in the note and in `messages.jsonl`. Only for `conversation`. |
| `subject` | The subject of the conversation on the day of the command, for a reader. It can be empty. Only for `conversation`. |
| `since` | The day of the command, in the time zone of the knowledge base. |

With no file, or with an empty list, nothing is left out.

## A file that cannot be read

A damaged file, or one of a newer version, never stops new mail. The run copies new mail with its text, does not
fetch the text of a mail that it listed before, and names `.left-out.json` in the report as failed. The command
`leave-out` then stops with exit code 1, says what to do, and does not write over the file.

A version before the one that has `leave-out` does not know the file and leaves it as it is. It copies the text of
each conversation that it writes.
