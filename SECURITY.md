# Security Policy

## Supported Versions

Security updates are provided for the most recently released version of Diachronic. Older versions do not receive backported fixes; please update to the latest release.

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public issues. Report them privately by email to **code@jkaindl.de** (PGP-encrypted mail is welcome). You will receive a prompt acknowledgement and updates as the fix progresses.

## Data Handling / Scope

Diachronic keeps earlier versions of your texts and exchanges them with other people, so old wording stays readable in more places than the note.

- **Earlier versions are plain copies.** Every stand is a full copy of the note in the folder of stands in your vault (`Diachronic` by default, hidden in the file list). A sentence you delete from the note stays in these copies, and they are synced and backed up with the vault. Deleting the note does not delete them.
- **Safety copies:** before the plugin changes a note that is not open in editing mode, its text is kept in `snapshots/` in the plugin folder.
- **Sending a text back** puts a copy into the vault folder `.diachronic-export` and opens the share sheet of the system. Open suggestions and comments are part of that copy, and so is the hidden block with the document's id, round and participants. **Release** removes the comments from the text, not from the earlier stands.
- **What goes to a language model, and when:** only when you start **AI correction**: the text of the note without its properties and the hidden block. Opening the connection section of the settings also asks the endpoints whether they are reachable and which models they offer; no note text goes along.
- **Where it goes:** to the endpoint you choose, from [LLM Endpoint Manager](https://github.com/johannes-kaindl/llm-endpoint-manager) if it is installed, otherwise from the list in the plugin's settings. An endpoint you chose by name is not replaced by another one. With **Automatic** and without LLM Endpoint Manager, the first reachable entry of the list is used.
- **API keys** entered in the plugin's own endpoint list are kept in Obsidian's secret storage, not in `data.json`. A key goes only over `https` or to your own computer, unless you allow plain `http` for that endpoint. Each device remembers the server a key was entered for; if the address of an entry changes to another server, the key is used there only after you allow it or enter a new one.
- **Known secrets are replaced before sending.** API keys, tokens and private keys in a known format are masked in the request. This works by patterns: a secret without a known format, a name or an address is sent as it stands.
- **The answer of the model** is checked before anything is written (length, marks, code, links) and comes into the note as suggestions you accept or reject. Through Koda a model cannot add or change commands or queries meant for other plugins.
- **Other plugins:** Koda can read a note with its suggestions and comments through Diachronic, and propose a revision or a comment under the name “Koda”. Diachronic hands Koda a preview to confirm before such a write, and saves a stand first. Any other installed plugin can call the same interface.
- **Command line:** the plugin's commands can read stands and suggestions, accept or reject them, take over a returned file and restore a stand. Steps that would overwrite or delete something need an extra switch.

If you have questions about the plugin's data handling beyond what is described here, the same private contact applies.
