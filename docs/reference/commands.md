---
plugin: diachronic
bereich: reference
summary: "All commands of the plugin, and the buttons of the Review tab."
---

# Commands

| Command | Id | Does |
|---|---|---|
| Hold as incoming | `diachronic:hold-incoming` | Gives the note a document id and the properties, saves "Round 1 – incoming". |
| Save stand… | `diachronic:save-stand` | Saves the current text as a stand, with a name if you give one (leave it empty for "Saved by hand"). A named stand is kept in full. Round and status stay. |
| Mark changes | `diachronic:mark-changes` | Writes the difference to the incoming text as suggestions and saves the marked stand. |
| Open sidebar | `diachronic:open-view` | Opens the sidebar with the tabs Review and Stands. |
| Comment on selection | `diachronic:comment` | Comments on the selected text (also in the editor context menu). |
| Accept next change | `diachronic:accept-next` | Accepts the next open change from the cursor. |
| Reject next change | `diachronic:reject-next` | Rejects it. |
| Send back | `diachronic:send` | Asks whether to send the note or a redline PDF, counts the round up, saves "Round N – outgoing", opens the share sheet. |
| Take over this file as the next round | `diachronic:take-over` | Treats the open note as a returned file. |
| Release | `diachronic:release` | Saves a version, removes comments, sets status released. |
| AI correction | `diachronic:ai-correct` | Sends the text of the note to the chosen model and writes its corrections as suggestions. |
| Open review page | `diachronic:review-page` | Shows the note like the redline PDF, with comments in the margin and ✓ and ✕ at every change. |
| Redline PDF | `diachronic:redline-pdf` | Exports the note with its changes as a PDF. |
| Clean version as PDF | `diachronic:clean-pdf` | Exports the text without changes and comments as a PDF. |

The Review tab offers Mark changes, Comment on selection, AI correction, Open review page, Send back, Release, Take over this file as the next round, Save stand…, Redline PDF and Clean version as PDF as buttons above the cards. On a note that is not tracked only Take over is shown.

Every command that writes needs your name in the settings. Commands that need a note are only offered while a note is open.
