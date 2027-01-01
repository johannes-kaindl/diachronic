# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) (without a `v` prefix).

## [Unreleased]

## [0.13.1] — 2027-01-01

### Changed

- In the “Request” section, the separate field for the reasoning effort is gone where there is a thinking level. A value you stored there keeps working and stays visible until you choose another level or reset it. Each field says what it does.

### Fixed

- A change to a property is no longer reported as done when you enter that property in *File properties* before it shows the new value; in that case the old value came back. The message then says to check the note before you try again.
- If LLM Endpoint Manager answers in an unexpected form, the plugin reports that there is no usable endpoint instead of failing.

## [0.13.0] — 2026-12-30

### Changed

- Koda can no longer add or change commands or queries meant for other plugins, neither in a proposal nor in a comment. A refusal says why, and nothing is written. What the note already holds stays as it is.
- AI correction applies the model profiles of LLM Endpoint Manager. Without the manager, or without profiles, nothing changes.
- An API key in Diachronic's own endpoint list belongs to the server it was entered for. If the address of an entry changes to another server, also through sync, the row says which server the key belongs to and offers **Use it here too**. Keys that are set up keep working. The list also says when a key is not stored on this device.
- Text from the other side stays text in the properties of stand notes, in stand files, and in the properties of a note when you take over, combine, hold as incoming or restore: other plugins do not run their name or version. The other side gets both back character for character, and comparing versions does not count this as a change. If you use a vault on several devices, update Diachronic on all of them; an older version reads such a stand file in full but reports it as changed from outside.

### Fixed

- Marking, accepting and rejecting, commenting, holding as incoming, sending back, releasing, restoring a stand and taking over a returned file report success only when the change is on disk. If the note cannot be saved, for example on a full disk, the message names the note. After marking, holding as incoming, sending back, releasing, restoring and taking over, the change is also taken out of the editor again, and a second try does not count the round up twice. An accepted or rejected change and a new comment stay in the open note: check it there.
- A returned file goes to the trash, and the "incoming" stand is stored, only after the note was saved. Until now a full disk could leave the old note and no returned file.
- Restoring a stand no longer replaces text that you typed while the current text was being saved as a stand.
- A note that is being edited in a Canvas card or in the page preview is changed in that editor. Until now the card or preview could save its old text over the change.
- A change in several places of an open note is written piece by piece, so the cursor stays where you work and a table cell you are typing in stays open.
- A comment by Koda keeps text such as `std::vector` or `fe80::1` as it is, so a search finds it.
- While a note is still loading or saving, nothing is written, and a message or the side panel says so. Until now such a click could end without any message.
- When a note is shown in two views, the one you type in saves first. Until now an open table cell could close and what you typed afterwards was lost.
- On the command line, a busy note and a change that could not be saved are named with the note and what to do next.
- Settings are no longer lost or overwritten without a notice in a few rare cases, for example when a damaged settings file arrives from another device.
- In the tab **Stands** the buttons above the list keep a distance to the tab bar and to each other, and the text of a row sits in its middle.

### Security

- Error messages no longer repeat a server address as typed, with a user name or password in it, and a failed request on the phone no longer quotes such a value from the message of the system. A request with a key accepts only `http` and `https` addresses.

## [0.12.0] — 2026-12-25

### Added

- **Send back** asks what to send: the note, for someone who uses Diachronic, or a redline PDF with the suggestions and comments to read, for everyone else. If you close the question, nothing is sent and the round does not count up.
- The reading view draws insertions, deletions, highlights and comments as the editor does. The file still holds the plain characters.

### Changed

- If `data.json` is there but cannot be read (damaged or half synced), the plugin does not start. Until now it started with default settings. The file stays as it is. A notice names it and offers “Start over with default settings”, which keeps the damaged file under another name. As soon as a readable version arrives, for example from Obsidian Sync, the plugin starts by itself.

### Fixed

- After you had taken over a returned file whose changes overlapped with yours, your own changes beside them could not be marked before sending back. Only **Send anyway** was left, and the other side did not see them as suggestions. Now they can be marked, and the open suggestions stay as they are.
- If Obsidian saves an open note at the moment Diachronic changes it, for example because you switch to another note, the change is no longer lost. Until now it could be missing from the note although it had been reported as done.
- A change to an open note also stays if it makes the properties shorter, or if the cursor is in a property that changes, such as the round. Until now Obsidian could bring the old value back.
- When Diachronic changes a note that is open in the editor, the numbers of the lines in and right below the change stay as they are. Until now Obsidian counted them again: “24. December” could become “5. December”.
- A note that is not stored as UTF-8 text, for example in Latin-1, is no longer changed; Diachronic says that it could not be written. Until now a change replaced its umlauts and other special characters for good.
- Insertions and deletions in the text have more contrast and are easier to read, in the light and in the dark theme.
- A comment by Koda is cleaned more thoroughly before it goes into a note.
- Hiding the folder with the stands in the file explorer now also works in pop-out windows.
- With Obsidian in German, the message after a failed AI correction gives the reason in German.
- While the LLM Endpoint Manager is turned on but cannot read its settings, nothing is sent to an older address stored in this plugin.
- A model server that accepts the connection but never answers no longer holds up the first request for minutes.
- If a settings change cannot be saved, for example on a full disk, a notice says so. Until now it was lost without a message when Obsidian closed.
- Command line: a control character in an answer can no longer clear the terminal or cover earlier lines.

## [0.11.1] — 2026-12-25

### Changed

- On phones and tablets, a model server that needs an API key must now allow requests from the app (CORS). Servers without a key work as before.

### Fixed

- Koda can revise a whole note that still has open suggestions, as long as the paragraphs with a suggestion stay unchanged. Before, such a proposal was refused.
- A revision by Koda that would separate a comment from the passage or suggestion it belongs to is refused.
- Before Diachronic changes a note that is not open for editing, it saves a copy. These copies now follow the note when you rename or move it; before, they stayed under the old name. You find them in the **Stands** tab under **Saved by plugins before a change**.
- If a settings file from another device arrives while the plugin is saving your change, the plugin now reads the file only after saving. Before, your change could be set back to the old value.

### Security

- With an API key, loading the model list and checking the server no longer follow a redirect to another server. Before, the key could be sent on to it.
- On phones and tablets, a request with an API key no longer follows a redirect. Before, your text and the key could be sent on to another address.
- The plugin's own endpoint list refuses a new address that contains a user name, password or key, because it would be saved unencrypted. Existing entries stay and show a warning.
- More secrets are masked before text goes to the model: `api_key` and `client_secret` fields, `Authorization: Basic` headers, and passwords in `curl` commands and `--password` options.

## [0.11.0] — 2026-12-24

### Added

- Command "Open sidebar"; every note command is reachable from the sidebar.
- Review changes with buttons in the text or on a review page.
- New command "AI correction" writes its suggestions as changes you can accept or reject.
- CLI: send back, take over, adopt, keep as new, mark returned changes, comment on quoted words.

### Changed

- Taking over a returned file now combines changes of both sides; only overlapping passages are put up for decision.

### Fixed

- Several data-safety problems in take-over, sending back and the command line (take-over and adopt now need delete).

## [0.10.1] — 2026-12-23

### Changed

- Requires Obsidian 1.16.2 or later.

### Fixed

- Docs: the README now names every place Diachronic writes (including the share copy in .diachronic-export and the trash after a take-over) and where stand notes live.

## [0.10.0] — 2026-12-22

### Added

- Note commands as buttons in the review sidebar; rejected Koda suggestions are not proposed again at the same place.

### Changed

- The plugin is built with obsidian-kit 0.161.0 and code-kit 0.131.0.

## [0.9.0] — 2026-12-17

### Added

- Koda tools for the review of a note (note paths, accept or reject a change with a dry run) and the matching command line actions.

## [0.8.0] — 2026-12-13

### Added

- CLI commands diachronic:save-stand, diachronic:accept and diachronic:reject, each with a dry run.

### Changed

- The buttons in the incoming-file and send-back notices are spaced apart.

### Fixed

- A comment the note refuses is no longer lost; the question opens again with your text.

## [0.7.2] — 2026-12-11

### Added

- The help row in the settings has a button to request a feature.

### Changed

- The details column of the version list is easier to read.

### Fixed

- A comment no longer lands in the wrong place in a note with Windows line endings when the note switches to reading view while you type it; nothing is written instead.
- Restoring a version that starts with a byte order mark keeps it.
- Empty folders left behind by removed copies are now deleted on desktop.

### Security

- Compared text shows more invisible characters (variation selectors, tag characters) as marks, so they cannot carry hidden text past a review.

## [0.7.1] — 2026-12-10

### Changed

- The editor menu offers the comment entry only in tracked notes.
- Kit pins move to obsidian-kit 0.145.0 and code-kit 0.120.0.

### Fixed

- Accepting or rejecting the next change, and commenting on a selection, now keep a copy of the note first when the note is in reading view.

## [0.7.0] — 2026-12-06

### Changed

- **Settings page:** the settings now open as one overview with a short value per row and sections — Author, Storage and Appearance — instead of one flat list. The folder row for hiding the stand folder in the file explorer is the shared one used by the other plugins; your saved values are kept as they are.
- Kit pins move to obsidian-kit 0.135.0 and code-kit 0.115.0.

## [0.6.0] — 2026-12-05

### Added

- **Stands tab:** below the stands of the note, the copies that plugins built on the same kit saved of the active file before they changed it, grouped by plugin. Copies of other plugins can only be viewed; nothing in their folders is written or deleted. Copies Diachronic saved before a decision in reading view can be restored there. The section also shows for notes Diachronic does not track and for files that are not notes.

### Fixed

- Accepting or rejecting a change, or restoring a stand, after switching the note to reading view without redrawing the side panel did nothing and showed no message. The note is now written; before a decision made in the side panel without an editor, a copy of the previous text is saved.
- In Live Preview, the new text of a replacement was struck through like the old one; now only the old text is.

### Changed

- Internal: the plugin's code now lives in the shared kit (`obsidian-kit`, app `diachronic`) and is vendored; the repository keeps the plugin shell, documentation and the GUI smoke test. Behaviour, settings, stored files and the command line are unchanged by this move. `styles.css` is now generated from the kit's style constants; the settings page and the review view look the same as before.
- Kit pins move to obsidian-kit 0.131.0 and code-kit 0.109.0.

## [0.5.0] — 2026-12-05

### Added

- **Command line:** with Obsidian's command line interface switched on, the plugin answers `diachronic:status`, `diachronic:changes`, `diachronic:stands`, `diachronic:diff`, `diachronic:hold-incoming` and `diachronic:mark-changes`. The two writing commands need a note and offer `dry-run`. See “Command line” in the README.

### Changed

- Kit pins move to obsidian-kit 0.126.0 and code-kit 0.105.0.

## [0.4.0] — 2026-12-02

Diachronic now needs Obsidian 1.15.1; the review view has a title of its own and its command is called after it.

### Changed

- **Obsidian 1.15.1 or newer is required** (`minAppVersion` 1.12.4 → 1.15.1); older versions keep the last compatible release.
- The side panel is titled **Review** (German **Prüfung**) instead of the plugin name, and its command is **Open review** / **Prüfung öffnen** (command id unchanged, bound hotkeys keep working).
- The note picker for taking over a returned file names itself (“Pick a note…” / „Notiz wählen …“); notes with the same name stem still come first.
- A note in a pop-out window now counts as “the note you are working on”, and the commands act on it.
- Kit pins move to obsidian-kit 0.116.0 and code-kit 0.97.0; the settings tab is drawn from its definitions only (no `display()`), and opening the review view, the settings and the note picker use the Kit building blocks.

## [0.3.2] — 2026-11-24

### Fixed

- A stand named like a time (`14:55`) is quoted in its commit note's properties (obsidian-kit 0.108.0).
- **The found text in the review list has a readable background in both themes.** The hit was drawn in the browser's yellow with light text in dark mode (contrast 1.3 to 1); it now takes the app's highlight colour (obsidian-kit 0.107.0, `--highlight-background`).

### Changed

- Kit pins move to obsidian-kit 0.108.0 and code-kit 0.88.0; the stand store creates its folders with the Kit `ensureDir` (parents top-down, a parallel call that wins the race is no error) instead of its own two helpers.


## [0.3.1] — 2026-11-24

### Fixed
- **A participant name with a line break is written to the note's properties.** The kit's property writer used to refuse such a value; it now writes it quoted with an escape and reads it back unchanged (obsidian-kit 0.96.0).
- The folded zone line in the editor no longer raises and swallows an error for every line that is not an entry (it checks for the opening brace first); the count and the latest time are the same.

### Changed
- Kit pins move to obsidian-kit 0.106.0 and code-kit 0.87.0; `styles.css` carries the kit's new review-list rules and the segmented control. The line-ending check uses the shared `detectEol`.

- **German "Stand festhalten…" has no space before the ellipsis (UI-STANDARD §11).** The command and the button in the Stands tab now match the English "Save stand…". The command id stays, so bound hotkeys keep working.

## [0.3.0] — 2026-11-15

### Changed
- The notes per saved stand now go by default to the folder `Stand notes` next to the folder for stands, no longer into a subfolder of it (setting *Folder for stand notes*, empty). Reason: a base does not list files under Settings → Files and links → Excluded files, so with the folder for stands excluded a base over the stand notes showed none of them (measured in Obsidian 1.15.1). A folder you set stays as it is, and notes already written are not moved: after the update new notes land in the new folder, the old ones stay where they are. The question about excluding the stands now says that the stand notes stay visible.

## [0.2.1] — 2026-11-15

### Fixed
- Writing the review fields (`diachronic-participants` and the others) into a note whose front matter has a block list with a blank line or a comment line inside no longer leaves the rest of that list behind as the value of the key before it (kit `frontmatter-patch` 0.94.0). Front matter is only written when Obsidian can read it; notes whose front matter Obsidian shows as “Invalid properties” stay untouched (before, the plugin wrote into them without the property becoming visible).

### Changed
- Shared building blocks updated to obsidian-kit 0.94.0 and code-kit 0.73.0. Review cards can show a decided state (not used yet).

## [0.2.0] — 2026-11-14

### Added
- A note per saved stand: message, author, time, reason, round, version and a link to the note it belongs to, as properties for a base. The notes go to a new setting *Folder for stand notes* (default: the subfolder `Stand notes` of the folder for stands, so the excluded-files entry and the hiding cover it). The stand files do not change. A note that cannot be written never loses the stand: Diachronic says so in a notice. Files in that folder are never taken for arrivals.

### Changed
- The author colours of the redline (setting *Colour by author*) keep a contrast of at least 4.5 : 1 in the default theme, Field Report and Kuro, light and dark (kit redline 0.88.0). The six places move closer together in colour, so the author's name beside each change stays the second way to tell authors apart.

## [0.1.3] — 2026-11-12

### Changed

- The comment and name dialogs now come from the shared kit: Enter starts a new line in a comment and Ctrl/Cmd+Enter sends it (before, Enter sent it, so a half-written paragraph could go out by accident); the buttons stay for the phone. An empty entry keeps the dialog open instead of closing it as a cancel, and Cancel, Escape or a tap outside still cancel.
- Insertions and deletions in the review cards and the version comparison are now drawn in a colour mixed with the text colour, so they keep a contrast of at least 4.5 : 1 against the background in the default theme, Field Report and Kuro, light and dark (the plain theme accents fell to about 2.9 : 1 in places). The shape still carries the meaning: deletions are struck through, insertions underlined.
- A note counts as living in the stand folder the way the file system reads the name: letter case, and dots or blanks at the end of the folder name, no longer let a stand file pass as an ordinary note when a file arrives.

## [0.1.2] — 2026-10-25

### Changed

- minAppVersion raised to 1.12.4, the lowest version the plugin was measured on (the GUI smoke ran on 1.12.4 and 1.14.5; the earlier 1.8.7 was backed only by the store lint).

## [0.1.1] — 2026-10-24

### Fixed

- A thread whose comments are only in the text (typed by hand, for example by the sender, with no entry in the hidden block) can now be marked as done, and so can a thread where only some comments have an entry. Before, the Done button did nothing for the first and left the second open for good. Diachronic adds the missing entries when you mark the thread done: the author is the name before the colon, "unknown" without one, and the time is the moment you marked it done, so the card then shows that date. Reopening works as for any thread.

## [0.1.0] — 2026-10-23

### Added

- First release (Stage 1): **stands per note**, **suggestions as CriticMarkup** written from the difference to the incoming text (word level, with a round-trip check before anything is written), the **review sidebar** (one card per change, accept, reject, comment, reply, resolve, accept or reject all), the **stands browser** with word-level comparison and restore, **send back** and **take over** a returned file (nothing is overwritten when both sides changed), **release**, editor marks with form (underline, strike-through) and an optional colour by author, and the settings tab.
- Works on desktop and mobile (no Node modules, no network access).
- **Save stand…** (command and a button in the Stands tab): save the text as it is now, with a name if you like. A named stand is kept in full.
- **Stands are Markdown files** (`.md`), so they sync to the phone without the sync switch "Sync all other types". Each is one JSON line in a fenced block without frontmatter, so Obsidian reads no links, tags or tasks from it, and carries a checksum: a stand file that another plugin changed (a linter on save, a template) is shown with a warning and never repaired silently.
- **The hidden block is folded in Live Preview** to one muted line ("▸ diachronic · 4 entries · last 10/19/26", readable contrast) instead of long grey raw lines. It opens on a click, Enter or Space, and while the cursor is inside it; in source mode it stays visible and editable (kit `critic-editor` option `foldZones`, obsidian-kit 0.65.0 to 0.66.2).
- Diachronic asks once, when it first creates the stands folder, whether to keep the folder out of search and graph, and opens Settings → Files and links for you (a plugin cannot set that entry).

### Changed

- **The Stands list in a narrow sidebar** keeps its label: the author and time column is capped at 45% of the row and shortened with an ellipsis (full text in the tooltip), instead of squeezing the label to a few characters (kit `version-list`, obsidian-kit 0.65.0).

### Known limits

- Stands appear in search, the graph and the quick switcher until the folder is added under Excluded files; if you use vault-rag, add the folder to its own list "Exclude" as well.
- On the Mac, *Send back* opens the exported file with the default app instead of a share menu.
- The reading view shows the marks as plain text.
