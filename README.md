# Diachronic

> 🇬🇧 English · [🇩🇪 Deutsch](https://github.com/johannes-kaindl/diachronic/blob/main/README.de.md)

**Track changes for Markdown: versions per note, word-level suggestions you accept or reject, comments, and a review sidebar.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/diachronic/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/diachronic/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/diachronic?label=release)](https://github.com/johannes-kaindl/diachronic/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian%201.15.1%2B%20·%20desktop%20and%20mobile-7c3aed)

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/diachronic/main/docs/images/hero.png" width="820" alt="A letter in the editor with word-level suggestions marked in the text and the review sidebar showing one card per change"></p>

A colleague writes a letter in Obsidian and sends it to you as one Markdown file. You rework it freely, Diachronic compares your version with what you received and writes the differences into the file as suggestions. She sees every change on its own card, accepts or rejects it, comments, and writes on. The suggestions are plain [CriticMarkup](https://criticmarkup.com/) in the text, so the file stays readable without the plugin.

## Features

- **Stands per note.** Every round starts with a saved stand; you can list the stands of a note, compare any two word by word and restore one. Older stands are stored as small changes, not as copies.
- **A note per stand.** Each saved stand also gets a small note with its message, author, time and a link to the note it belongs to, as properties for a base (for example: who held which stand, when, on which notes). The stand file itself stays as it is.
- **Suggestions you accept one by one.** "Mark changes" turns the difference to the incoming text into insertions, deletions and replacements. Nothing is written unless you press a button.
- **Review sidebar.** One card per change with Accept, Reject and Comment, comment threads with replies and "Resolve", all in text order. Works on the phone, too.
- **Comments** on changes and on any passage of text.
- **Send back and take over.** "Send back" counts the round up and opens the share sheet; a returned file with the same document id is offered as the next round, and nothing is overwritten when both sides changed.
- **Release.** When no change is open, "Release" saves version v1, removes the comments from the text and sets the status in the frontmatter.
- **Readable without the plugin.** Insertions are underlined, deletions struck through, never by colour alone. Other CriticMarkup plugins can read the marks.

## Requirements

- **Obsidian 1.15.1+**, desktop and mobile (iPhone and iPad).
- No other plugin and no network access. Diachronic writes only the notes you work on and its own folders of stands and stand notes.

## Install

### Community plugins

Open **Settings → Community plugins → Browse**, search for **Diachronic**, install and enable it.

### Manual

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/johannes-kaindl/diachronic/releases) into `<vault>/.obsidian/plugins/diachronic/` (use your configuration folder if it is not `.obsidian`), then enable **Diachronic** under **Settings → Community plugins**.

### BRAT (beta)

Install the BRAT plugin, choose **Add beta plugin** and enter the repository `johannes-kaindl/diachronic`.

### From source

```bash
git clone https://github.com/johannes-kaindl/diachronic
cd diachronic
npm install
npm run build   # produces main.js
```

## Quick start

1. Open **Settings → Diachronic** and enter your name. It stands on every suggestion and comment you write.
2. Open the note you received and run **Hold as incoming** (command palette). The note gets a document id in its properties and a first stand.
3. Rework the text as you like, without any special mode.
4. Run **Mark changes**. Your changes appear as suggestions in the text.
5. Run **Open review** to see them as cards; accept, reject or comment.
6. **Send back** counts the round up and opens the share sheet for the file.

## Usage

<a href="https://raw.githubusercontent.com/johannes-kaindl/diachronic/main/docs/images/review.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/diachronic/main/docs/images/thumbs/review.png" width="380" alt="The review sidebar: three change cards with Accept, Reject and Comment, and one comment card with Reply and Resolve"></a><br><sub>Click the preview for the full-size image</sub>

- **Review tab:** a card per change (author, time, kind, the words around it) and per comment thread. A click on a card jumps to the passage; a click on a mark in the text opens its card. "Accept all" and "Reject all" save a stand first and ask for confirmation.
- **Stands tab:** the stands of the note grouped by round. Choose one to compare it with the current text or with another stand, or to restore it. Restoring saves the current text first. Below them the tab lists the copies plugins built on the same kit saved of this file before they changed it, grouped by plugin. Copies of other plugins can only be viewed here (restoring is done in the plugin that saved them); copies Diachronic saved before a decision in reading view can be restored. These copies stay on the device.

<img src="https://raw.githubusercontent.com/johannes-kaindl/diachronic/main/docs/images/diff.png" width="820" alt="Word-level comparison in one column: the deleted word struck through, the inserted words underlined">

- **Commands:** Hold as incoming, Mark changes, Open review, Comment on selection, Accept next change, Reject next change, Send back, Take over this file as the next round, Release. Assign hotkeys under Settings → Hotkeys; none are set.
- **Colour by author:** a setting, off by default. The kind of a change always shows by form.

## Command line

The plugin adds commands to Obsidian's command line interface (it has to be switched on in Obsidian's general settings). The commands need Obsidian 1.12.2 or newer; this plugin needs 1.15.1 anyway. They run as `obsidian <command>` against the running desktop app and answer in English. In a vault that is not the default one, only `vault=<name>` as the **first** argument reaches them; without it the interface answers `Error: Command … not found`. Add `format=json` for scripts and read `ok` there: the exit code of the interface is 0 for errors too and stderr stays empty (`obsidian-shell run` turns that into exit 20).

| Command | Parameters | What it does |
|---|---|---|
| `diachronic:status` | | Lists the commands and the settings; says whether an author name is set, never the name |
| `diachronic:changes` | `path=` or `file=`; `limit=` | Reads: the open suggestions and comment threads of one tracked note |
| `diachronic:stands` | `path=` or `file=`; `limit=` | Reads: the saved stands of the note, newest first |
| `diachronic:diff` | `path=` or `file=`; `stand=<id>`; `against=<id>`, `limit=` | Reads: word-level changes from a stand to the current text, or between two stands (the older one first) |
| `diachronic:hold-incoming` | `path=` or `file=`; `dry-run` | Writes: starts tracking the note and saves the first stand |
| `diachronic:mark-changes` | `path=` or `file=`; `dry-run` | Writes: puts the changes since the incoming stand (or the last marking) into the note as suggestions and saves a stand |

`path=` is an exact path from the vault root, `file=` is resolved like a wikilink. `limit=` is 1 to 500, 50 by default. A writing command takes exactly one note and never falls back to the active one.

- **Besides the note**, the two writing commands add a stand under the stand folder and a stand note under the stand-note folder; marking may rewrite an older stand file as a difference. `paths` names all of them. A dry run names the note and the stand files that would be rewritten; the names of new files are random and known after the run.
- **A note that is open in editing mode** is changed in its editor, as the commands in the app do; Obsidian writes the file shortly after.
- **Both writing commands are refused without an author name** in the settings. `hold-incoming` is also refused while the stand folder does not exist yet and the app has not asked whether to exclude it from search: save the first stand in the app.
- Accepting, rejecting, commenting, restoring, sending back, taking over and releasing are not offered on the command line.

Reading the open changes of a note:

```text
$ obsidian vault=<vault> diachronic:changes path=Reviewed.md
Reviewed.md: 1 open change, 1 comment thread (round 1).
1. insertion [foreign:4] by Unknown: "The door is open today." -> "The red door is open today."
2. comment [foreign:32] Bo Example: really?
```

Comparing a stand with the current text (the ids come from `diachronic:stands`):

```text
$ obsidian vault=<vault> diachronic:diff path=Letter.md stand=r1-incoming-aaaa1111
Letter.md: from "Round 1 – incoming" to the current text: 2 insertions, 2 deletions.
del: would like
ins: want
del: by Friday
ins: soon
```

A dry run of the marking, then the run itself (answers shortened to the fields that carry the result):

```text
$ obsidian vault=<vault> diachronic:mark-changes path=Letter.md dry-run format=json
{"ok":true,"effect":"none","dry_run":true,"planned":{"effect":"changed","paths":["Letter.md","Diachronic/seedletter/r1-manual-bbbb2222.md"]},"data":{"new_suggestions":2, …}, …}

$ obsidian vault=<vault> diachronic:mark-changes path=Letter.md format=json
{"ok":true,"effect":"changed","paths":["Letter.md","Diachronic/seedletter/r1-marked-….md","Diachronic/seedletter/r1-manual-bbbb2222.md","Stand notes/r1-marked-….md"], …}
```

A refusal, with nothing written:

```text
$ obsidian vault=<vault> diachronic:hold-incoming path=Late.md format=json
{"contract":1,"ok":false,"command":"diachronic:hold-incoming","error":{"code":"refused","message":"this would create the stand folder for the first time, and the app then asks a question","hint":"Hold the first note as incoming in the app; after that the command line can."}}
```

## Configuration

**Settings → Community plugins → Diachronic:** your name, the folder for stands (default `Diachronic`), the folder for stand notes (default: the folder `Stand notes` next to it, outside it on purpose, because a base does not list files under Excluded files), hiding the folder for stands in the file explorer (on) and colour by author (off). Details in the [reference](https://github.com/johannes-kaindl/diachronic/blob/main/docs/reference/settings.md).

## How it works

A suggestion is a CriticMarkup mark in the text (`{++new++}`, `{--old--}`, `{~~old~>new~~}`). Who wrote it and when sits in a hidden block at the end of the note, so the marks stay clean. The stands live in a folder you choose, found by the document id in the properties, so they follow a renamed note. Read [Why CriticMarkup](https://github.com/johannes-kaindl/diachronic/blob/main/docs/explanation/why-criticmarkup.md) and [Stands and the file format](https://github.com/johannes-kaindl/diachronic/blob/main/docs/explanation/stands.md).

## Known limits

- Stands are Markdown files, so Obsidian lists them in search, the graph and the quick switcher until you add the folder under Excluded files (Diachronic asks once and opens the setting). The stand notes lie in a subfolder of it and are covered by the same entry; if you choose another folder for them, add that one too. Plugins that index your notes, such as semantic search, need the folder in their own exclude list.
- On the Mac, *Send back* opens the exported file with your default app instead of a share menu.
- The reading view shows the marks as plain text; the editor marks them.
- A returned file that holds new marks of the sender next to unmarked changes cannot be compared automatically.

## Documentation

[Documentation index](https://github.com/johannes-kaindl/diachronic/blob/main/docs/README.md): getting started, how-tos, reference and explanation.

## License

Code under [AGPL-3.0-or-later](https://github.com/johannes-kaindl/diachronic/blob/main/LICENSE), documentation under [CC BY-SA 4.0](https://github.com/johannes-kaindl/diachronic/blob/main/LICENSE-DOCS). A commercial license is available on request, see [LICENSING.md](https://github.com/johannes-kaindl/diachronic/blob/main/LICENSING.md).
