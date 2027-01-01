# Guide of ask-marcel-office-sync

Everything that is not on the [front page](../README.md). A page can say "see Time zone": find that name here.

## Start and use it

- **[Install](install.md)**: [Requirements](install.md#requirements), [Install](install.md#install-1), [Change from the version with the old name](install.md#change-from-the-version-with-the-old-name)
- **[Run it, and keep it up to date](run.md)**: [Run](run.md#run), [What changed in each run](run.md#what-changed-in-each-run), [Time zone](run.md#time-zone), [Options](run.md#options), [Configuration](run.md#configuration), [Keep a copy in git (optional)](run.md#keep-a-copy-in-git-optional)
- **[How far back it reads](how-far-back.md)**: [How far back](how-far-back.md#how-far-back)
- **[Delete old notes](prune.md)**: [Prune old notes](prune.md#prune-old-notes)
- **[Get one file or one conversation](get-one-item.md)**: [Get one file or one mail conversation](get-one-item.md#get-one-file-or-one-mail-conversation)
- **[Run it again: changes, stops and repairs](re-running.md)**: [Re-running](re-running.md#re-running), [A list that Microsoft gives in part](re-running.md#a-list-that-microsoft-gives-in-part), [A record that cannot be read, or is damaged](re-running.md#a-record-that-cannot-be-read-or-is-damaged)

## What the files look like

- **[The folder that it makes](kb-folder.md)**: [What lands in `kb/`](kb-folder.md#what-lands-in-kb), [Names on disk](kb-folder.md#names-on-disk), [How each kind of file is handled](kb-folder.md#how-each-kind-of-file-is-handled), [Pictures and scanned PDF files](kb-folder.md#pictures-and-scanned-pdf-files), [Who can open a site](kb-folder.md#who-can-open-a-site), [Time limit of a conversion](kb-folder.md#time-limit-of-a-conversion), [What did not make it in](kb-folder.md#what-did-not-make-it-in)
- **[Mail in the copy](notes-mail.md)**: [What a mailbox sync writes](notes-mail.md#what-a-mailbox-sync-writes), [Leave out a sender or a conversation](notes-mail.md#leave-out-a-sender-or-a-conversation), [What a group inbox sync writes](notes-mail.md#what-a-group-inbox-sync-writes)
- **[Calendar and people in the copy](notes-calendar-people.md)**: [What a calendar sync writes](notes-calendar-people.md#what-a-calendar-sync-writes), [What a people sync writes](notes-calendar-people.md#what-a-people-sync-writes)
- **[Teams in the copy: channels and chats](notes-teams.md)**: [What a Teams sync writes](notes-teams.md#what-a-teams-sync-writes), [What a Teams chats sync writes](notes-teams.md#what-a-teams-chats-sync-writes)
- **[Tasks in the copy: To Do and Planner](notes-tasks.md)**: [What a To Do sync writes](notes-tasks.md#what-a-to-do-sync-writes), [What a Planner sync writes](notes-tasks.md#what-a-planner-sync-writes)
- **[OneNote and SharePoint lists in the copy](notes-onenote-lists.md)**: [What a OneNote sync writes](notes-onenote-lists.md#what-a-onenote-sync-writes), [What a SharePoint lists sync writes](notes-onenote-lists.md#what-a-sharepoint-lists-sync-writes)

## For a program that reads the files

- [The change file](change-file.md), [the problem file](problems-file.md), [the file of the chosen sources](chosen-sources-file.md), [the file of the new sources](new-sources-file.md) and [the file of the mail that you left out](left-out-file.md)

## For a person who changes the code

- [Develop ask-marcel-office-sync](development.md) and [Contribute](../CONTRIBUTING.md)
- [How this tool uses the libraries of ask-marcel-office-cli](marcel-library-map.md)
- Old requests to that library, kept for the record: [group posts, checked](report-group-thread-posts-verified.md),
  [conversion](request-conversion-fidelity.md), [group plans](request-group-planner-plans.md),
  [parity of group posts](request-group-post-parity.md), [group posts](request-group-thread-posts.md),
  [JSON and the channel delta](request-json-download-and-channel-delta.md), [missing parts](request-missing-parts.md),
  [channel messages](request-teams-channel-messages.md), [chats](request-teams-chat-library.md),
  [people delta](request-users-delta.md)
