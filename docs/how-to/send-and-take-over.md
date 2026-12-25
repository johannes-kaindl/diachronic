---
plugin: diachronic
bereich: how-to
summary: "Send a note back and take over the answer."
---

# Send a note back and take over the answer

## Send back

Run *Send back*. If you changed the text but did not mark the changes, a notice offers *Mark first* or *Send anyway*. Then Diachronic asks what to send:

- **Note**: for someone who uses Diachronic. Their changes come back in this file, and you can take it over as the next round.
- **Redline PDF**: for everyone else. The PDF shows your suggestions and comments to read; the answer comes back by other means, not as a file you can take over.

Press Esc to send nothing; the round does not count up then.

After your choice the round in the properties counts up, the stand "Round N – outgoing" is saved and the share sheet opens with the file. On the Mac there is no share sheet to open: the exported file opens with the app your Mac has chosen for this kind of file, and you send it from there (or from the Finder). On the iPhone the share sheet opens.

## Take over a returned file

When a file with the same document id as one of your notes appears in the vault under another name (for example "Letter (1).md"), a notice offers *Take over as round N*. You can also open the file and run *Take over this file as the next round*.

1. Diachronic compares your note with the stand you sent. If only the returned file changed, it replaces your note. A file from an earlier round, or one that is unchanged since you sent it, is refused, and so is a take-over while several other files carry the same document id.
2. If **both** changed, the changes are combined only when the returned file is clearly the answer to your last sending (its round is the next one), the stands can be read, no lines were moved and the changes do not collide in a way that cannot be shown. What the other side changed in the text then stands as suggestions (*Accept* takes their version, *Reject* keeps yours); your own changes stay unmarked. Their changes to the properties and behind the hidden block are taken over directly, without a suggestion. In every other case **nothing is written**: a comparison shows the difference with the reason, and you decide by hand.
3. You confirm. The current text of your note is saved as a stand, the result goes into your note, the stand "Round N – incoming" is saved, and the returned file goes to the trash (as set in Obsidian).
4. If the returned file replaced your note and holds changes that are **not marked**, Diachronic offers to compare them with what you sent and mark them as suggestions by the sender (name from the participants, or you type it).

## A file with an unknown id

A returned file whose id this vault does not know (for example the colleague's first answer) can be taken over into a note you choose, or kept as a new document. Taking it over into a note replaces that note's text; the old text is saved as a stand first.
