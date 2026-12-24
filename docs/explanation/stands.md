---
plugin: diachronic
bereich: explanation
summary: "A stand is a saved version of one note."
---

# Stands and the file format

A **stand** is a saved version of one note. Diachronic saves one only at a deliberate step, never when you merely save the file:

- *Hold as incoming* and taking over a returned file: "Round N – incoming".
- *Mark changes*: "Round N – marked" (so a second marking in the same round compares against the first).
- *Send back*: "Round N – outgoing", the base for comparing and combining the answer of the next round.
- *Save stand…* (command, and a button above the list in the Stands tab): the text as it is now, with a name if you give one. A named stand is an anchor. It belongs to the current round and changes neither round nor status.
- Before anything that touches more than one card (accept all, reject all, restore, take over, release) and on *Release* itself ("v1").

## Why not Git

Diachronic does not use a Git program or a Git library. It has to run on the phone as well as on the desktop, where a plugin cannot start other programs, and the community store's review warns about plugins that do. A stand carries the things a commit would (an identifier, time, author, predecessor and an optional name). Branches and remote repositories are not part of Diachronic today.

## Why Markdown files in a folder

A stand has to survive three things: Obsidian Sync, renaming the note, and indexing by search and by other plugins. A folder without a leading dot is synced (Obsidian Sync skips folders that begin with a dot). Of all file types only Markdown reaches the phone without the sync switch "Sync all other types" (off by default, set per device), so a stand is a `.md` file. The price: Obsidian sees every stand as a note. Diachronic therefore writes a stand as one JSON line inside a fenced block, without frontmatter. Links, tags, tasks, headings and comments inside a fence are not read by Obsidian, so a stand never adds a link to the graph or a task to your task list (checked in the smoke test against an ordinary note with the same text).

Stands still show up in search, the graph and the quick switcher. Diachronic asks once, when it first creates the folder, whether to keep them out, and opens the setting for you: add the folder under Settings → Files and links → Excluded files. Obsidian offers no way for a plugin to set that entry, so the choice stays with you. If you use vault-rag, add the folder to its own list "Exclude" as well: vault-rag does not read Obsidian's Excluded files.

## A note per stand

The stand file is built to be left alone: its text is one JSON line in a fence, so that nothing in it counts as a link or a task. That makes it useless for questions such as "which stands did Anna hold last week, and on which notes?". For those, every saved stand also gets a small note in its own folder, with the message, the author, the time and a link to the note as properties (see the [file format](../reference/file-format.md)); a base can list, filter and group them. The stand file stays as it is; the note holds nothing of the text. By default the folder is `Stand notes` next to the folder for stands, not inside it: a base does not list files under Excluded files (measured: with the folder for stands excluded, a base over the stand notes showed none of them), so these notes stay visible in search and graph on purpose. A plugin that indexes your notes (semantic search, for example) has its own exclude list: add the folder there if you do not want them indexed.

A stand over several notes at once is not part of this; every stand still belongs to one note.

## Edited from outside

Other plugins that write to notes (a linter on save, a template on creation) see a stand file as a note and may change it. Every stand file carries a SHA-256 of its payload and must equal its own canonical form. When it does not, Diachronic still shows the stand, marks the file in a warning above the list and in a notice, and never repairs it by itself: check it before you restore from it. A file that holds no readable stand at all is skipped and counted in a notice.

## How they are stored

The newest stand is stored in full, older ones as changes towards the next newer one, so a long history is a few small files. Anchors (incoming, outgoing, release, named stands) stay in full as safety points: a damaged change file costs at most the stretch up to the next anchor. Every stand carries a SHA-256; Diachronic never shows a text it could not verify.

## What Diachronic does not do

It does not write into your note without a step of yours. When a returned file and your note have both changed, it combines them only where that is safe and otherwise writes nothing (see [Send a note back and take over the answer](../how-to/send-and-take-over.md)). It uses the network only for the AI correction and the connection settings behind it.
