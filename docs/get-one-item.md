# Get one file or one conversation

The front page is the [README](../README.md), and all pages are in [this list](README.md).

### Get one file or one mail conversation

`ask-marcel-office-sync get` gets one item, not a full source. It takes one value:

```bash
ask-marcel-office-sync get "https://contoso.sharepoint.com/sites/Pepco/Shared Documents/QBR.pptx"
ask-marcel-office-sync get AAMkAGI2TG93AAA=
ask-marcel-office-sync get "C:\Users\me\Desktop\Roadmap.pptx"
```

| Value | What ask-marcel-office-sync gets |
|---|---|
| The address of a file on SharePoint or OneDrive | That file. This can be the `webUrl` of the file, or a link from "Copy link". ask-marcel-office-sync finds the library and the file from the address, so you do not give two ids |
| The id of a mail message | The full conversation of that message, with its attachments and its linked files |
| The RFC `Message-ID` of a mail, for example `"<abc@example.com>"`. This is the `key` of a `moved` mail row in the change file and the `internet_message_id` of a message in a thread note. You can give it with or without the angle brackets | The same conversation. If the mailbox has two copies of the mail, for example one in Sent Items and one in Inbox, ask-marcel-office-sync uses the first copy. The two copies are in the same conversation |
| The id of a conversation (the `conversationId` that `ask-marcel` prints) | That conversation |
| The address of a mail in Outlook on the web, on `outlook.office.com`, `outlook.office365.com` or `outlook.cloud.microsoft`. This can be the `webLink` of the message | The same conversation |
| The path of a file on the disk: with a drive letter (`C:\…`), a UNC path (`\\server\…`), a path that starts with `/`, `./` or `../`, a path with a `\`, or a file name with an extension (`Roadmap.pptx`, in the current folder) | That file, read with no sign-in and no call to Microsoft 365 (see `kb/Picked/Local/` below) |

ask-marcel-office-sync prints the path of the markdown file on the standard output, and nothing else there. Thus a
script or an agent can read the file immediately. The exit code is 0 for success. If ask-marcel-office-sync cannot
get the item, it prints the cause and the exit code is 1. If Microsoft 365 refuses only the pictures or the scanned
pages of a file, the text is there and the exit code is 0. A line on stderr that starts with `warning: ` says what is
missing: get the file again later. The cause has the same words as the
report of a sync. If no file is at the address, or if you
cannot open the file, the cause is `no file is at this address, or you cannot open it`. Microsoft 365
gives the same answer for the two conditions. The cause ends with the words of Microsoft 365, for
example `(Graph: sharesAccessDenied: …)`. Give these words when you report a problem.

The item goes in `kb/Picked/`, with the same files as a sync writes:

```
kb/Picked/
  Files/<Site>/<Library>/<folders>/QBR.pptx.md      the text of the file
  Mailbox/threads/<day>-<id>-<subject>/<subject>.md the conversation, with its attachments
  Local/Roadmap-1a2b3c4d.pptx.md                     a file of the disk
```

The kind of the file sets the files that ask-marcel-office-sync writes adjacent to the text:

| Kind | Files that ask-marcel-office-sync writes |
|---|---|
| Text document (`.txt`, `.html`, `.odt` and the other text kinds), invitation (`.ics`), shortcut (`.url`) | Only the text, `Minutes.odt.md` |
| Presentation (`.pptx`, `.ppt`) and `.rtf` | The text and a PDF of the slides, `QBR.pptx.md` and `QBR.pptx.pdf` |
| Word document (`.docx`, `.docm`, `.doc`), workbook, PDF, picture and `.svg` | The text and the original file, `Budget.xlsx.md` and `Budget.xlsx` |
| Saved email (`.eml`) | A folder `Fwd.eml/` that holds the text `Fwd.eml.md` and each file that the email carried |
| Archive (`.zip`) | A folder `Pack.zip/` that holds the archive and one text file for each file in it. For an archive, ask-marcel-office-sync prints the path of this folder |

The pictures of a Word document or a workbook go in the folder `<name>.media/`, adjacent to the
text. If the folders of the file are too deep for the path limit of Windows, the file goes directly
in `Files/<Site>/<Library>/`. Then its name has a hash of its folders, for example
`QBR-1a2b3c4d.pptx.md`, and the folder of a saved email or an archive has the name without the
extension.

A file on the disk goes in `kb/Picked/Local/`, with the same files as a file of a library. Its name
has a hash of its folder. Thus the same file goes to the same path each time, and two files with the
same name from two folders go to two paths. The note gives `source: local file` and the name of the
file, but not the full path of the disk, because that path holds the name of the user of the
computer. ask-marcel-office-sync reads the file with no call to Microsoft 365, thus this get needs no sign-in.
`--max-size-mb` and `--convert-timeout` apply. `--convert-timeout` stops the text conversion, but not
the read of the pictures of the file, as for a file of a library. A file that needs a PDF render cannot use OneDrive
from the disk: a presentation (`.pptx`) gives its text and a note that the slides were not
rendered, and a `.ppt` or an `.rtf` fails. A path in the export folder, or a folder, stops the get
with exit code 2.

`kb/Picked/` has no state file. Thus `update` does not refresh these items, and it does not start to
sync the source that an item came from. To refresh an item, get it again. `get` accepts only `--out`,
`--max-size-mb`, `--convert-timeout` and `--help`. Each other flag stops the run with exit code 2
and a message that names the flag.
