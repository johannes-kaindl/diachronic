# Capture contract — README images

This folder holds the images that `README.md` and `README.de.md` embed. All but `hero-clip.webp` are recorded by `scripts/shots.ts` against a second Obsidian instance with the fixture vault (`npm run smoke:gui -- --setup`).

## Classes

| Class | Embedding | Limit |
|---|---|---|
| `hero-video` | `width="800"`, centered, right after the badges, centered caption below | landscape (H ≤ W) |
| `feature` | `width="820"` | H/W ≤ 1.6 |
| `detail` | preview `width="380"`, linked to the full image | no height limit |

## Images

| File | Class | Referenced by | Must show |
|---|---|---|---|
| `hero-clip.webp` | hero-video | `README.md`, `README.de.md` (top, with a caption below) | The README clip from clipwerk (`plugins/diachronic`, built with `bin/plugin-stueck diachronic`), from the recording `entscheiden/` (§ Store listing; recorded at commit `bbe5fce`, Diachronic 0.11.1, Obsidian 1.16.2): the command **Mark changes** and Enter, two suggestions in the text, ✓ keeps Friday → Saturday, ✕ drops "Bring a chair.". Every action is announced first, the rest of the window is dimmed. 11.5 s, 1280 px wide, animated WebP. Not recorded by `npm run shots`, copied by hand. |
| `review.png` | detail | README (Usage) | The review sidebar at 400 px: the buttons for the whole note, then three change cards (replacement, insertion, deletion) with Accept, Reject, Comment, and one comment card with Reply and Resolve. |
| `diff.png` | feature | README (Usage) | The comparison of the incoming stand with the current text in one column, deletion struck through, insertion underlined. |
| `stands.png` | detail | docs (how-to/restore-a-stand) | The Stands tab with a chosen stand and its actions. |
| `reading.png` | feature | docs (explanation/why-criticmarkup) | The reading view of the example letter: the block is invisible, insertions are underlined, deletions struck through, the comment stands in square brackets; no CriticMarkup characters are left. |
| `narrow.png` | detail | docs (tutorial, step 6) | The review sidebar at about 470 px, one column: the buttons for the whole note, then the cards, all buttons visible. |

## Recipe

Record in a second instance (own profile, own port, English surface via `--lang=en-US` at start), never in the regular instance:

```bash
npm run build && npm run smoke:gui -- --setup
# start the instance as in the header of scripts/gui-smoke.ts, with --lang=en-US, lock with --exclusive focus, then:
npm run shots -- --port <port>
```

The narrow image is a narrow desktop window with the left sidebar collapsed; it is not a proof for the phone (Obsidian's mobile shell is missing).

## Store listing

The pictures for the Obsidian store and the README clip are composed in clipwerk (`plugins/diachronic`) from recordings of this repo, made by `scripts/listing.ts` (`npm run listing`). It never touches the images above; the finished clip is copied to `hero-clip.webp` by hand. The output (`out/listing/`) is not tracked; next to each picture lies a JSON file with its size, the font size of the main spot, commit, versions and date.

State: default theme in dark, no left sidebar, no ribbon, no status bar, properties hidden. Desktop at three image pixels per CSS pixel; phone in Obsidian's mobile emulation, 440 × 956 (iPhone Pro Max), four image pixels per CSS pixel. The emulation is not the device: what only the phone can prove (tapping, writing, comparing stands) stays unclaimed until it is checked on an iPhone.

The data is invented: a short note before and after a rewrite, `fixture/listing/before.md` and `after.md`, shown as **Robin's party**, author Alex, one comment by Sam. The driver creates the document id, the stands, the marks and the comment from the plugin core with the date 2026-10-10; in the clips **Mark changes** runs in the plugin. At the end the throwaway vault and the settings are put back.

| Recording | Must show |
|---|---|
| `entscheiden/` | Clip sequence with **Review view: Also buttons in the text**, window 800 × 317: the command palette with **Diachronic: Mark changes**, then Enter (two marks, each with ✓ and ✕, the folded metadata line), ✓ on Friday → Saturday, ✕ on "Bring a chair.". The run fails unless the note then reads as `after.md` without that last line. |
| `seite` | The review page of the note: Friday struck through, Saturday underlined, "Bring a chair." underlined, ✓ and ✕ at both changes. Used for the result picture and the "after" half. The window is 372 px wide, so the whole dialog fits the picture. |
| `vorher` | The rewritten note in the editor, no marks. |
| `karten` | The review sidebar, 340 px: the buttons above the cards and two change cards with Accept, Reject, Comment. |
| `kommentar` | The review sidebar with the comment card by Sam, with Reply and Resolve. |
| `staende` | The **Stands** tab, 440 px: two saved stands of round 1 (incoming, marked), the incoming one selected, with the two compare buttons and Restore. |
| `karten-mobil` | The change cards on the phone. |
| `notiz-mobil` | The rewritten note on the phone. |
| `notiz-marken-mobil` | The same note on the phone with the marks, default setting (no buttons in the text). |
| `karte-kommentar-mobil` | A change card and the comment card with Reply and Resolve on the phone. |
| `staende-mobil` | The **Stands** tab on the phone, incoming stand selected. |
| `entscheiden-karten/` | Fallback clip, only with `--only`: sidebar at most 438 × 408, buttons **Mark changes**, **Accept**, **Reject**. |

```bash
npm run build && npm run shots -- --setup
npm run listing -- --port <port>                    # everything but the fallback; --only entscheiden,seite for a selection
```
