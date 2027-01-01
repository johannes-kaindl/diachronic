// vendored from obsidian-kit@0.178.0, src/apps/diachronic/obsidian/editor-io.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App, Editor, TFile } from "obsidian";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";
import { editNote, NoteNotSavedError, replaceNote } from "../../../kit-obsidian/edit-note";
import { NoteFieldRevertError } from "../../../kit/note-edit";
import { sourceEditor, obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { NoteBusyError, readNoteText } from "../../../kit/note-edit";
import { errorMessage } from "../../../kit/error-message";

/** Die Notiz, an der gearbeitet wird; `editor` nur im Bearbeitungsmodus (Quelle oder Live-Vorschau), für Cursor und Auswahl. Gelesen und geschrieben wird über `readDoc` und `writeDoc`. */
export interface ActiveDoc { file: TFile; editor: Editor | null }

/**
 * Die Notiz, die gemeint ist: die aktive Markdown-Ansicht, sonst die zuletzt benutzte im Hauptbereich oder in einem Pop-out
 * (Kit `mainMarkdownView`). Steht der Fokus in unserer Seitenleiste, ist dort keine Markdown-Ansicht aktiv, die Notiz daneben ist gemeint.
 */
export function activeDoc(app: App): ActiveDoc | null {
  const main = mainMarkdownView(app);
  return main ? { file: main.file, editor: main.editor } : null;
}

/**
 * Die Notiz `file` samt ihrem Editor, wenn sie irgendwo im Bearbeitungsmodus offen ist, sonst ohne. Für Aufrufer, die ihr Ziel nennen
 * statt „die Notiz, an der gearbeitet wird“ (das CLI): auch dann gilt der offene Editor, die Platte hinkt ihm hinterher.
 */
export function docFor(app: App, file: TFile): ActiveDoc {
  return { file, editor: sourceEditor(app, file.path) };
}

/** Abgelehnt oder nicht geschrieben. `reason`: der Grund von `transform`, sonst `busy` (die Notiz lädt oder sichert noch), `unsaved`, `unconfirmed` (geschrieben, aber ein Feld der Seitenleiste kann den alten Wert zurückbringen) oder `write-failed`; für diese vier nennt `message` die Notiz. */
export interface Refused { ok: false; reason: string; message?: string }
export type WriteOutcome = { ok: true } | Refused;
export type Transform = (text: string) => { ok: true; text: string } | { ok: false; reason: string };

/**
 * Der Text der Notiz aus der Quelle, über die `writeDoc` jetzt schriebe: der offene Quell-Editor, sonst der Vault, ohne BOM. Wirft `NoteBusyError`, solange die Notiz lädt oder sichert.
 * Ein beim Zeichnen gemerkter Editor zählt nicht: sein Blatt kann seitdem in den Lesemodus gewechselt oder weitergezogen sein.
 */
export async function readDoc(app: App, doc: ActiveDoc): Promise<string> {
  return (await readNoteText(obsidianWritePorts(app), doc.file.path)).replace(/^\uFEFF/, "");
}

/**
 * Schreibt das Ergebnis von `transform` in die Notiz (Kit `editNote`): im Bearbeitungsmodus als ein Undo-Schritt mit dem kleinsten Bereich, sonst in die Datei. `ok` heißt, die Änderung steht auf der Platte;
 * erst dann speichern die Aufrufer den Stand dazu oder räumen eine übernommene Datei weg. Lässt sich die Notiz nicht sichern, nimmt `writeDoc` die Änderung im Editor wieder heraus: Sonst zählte der zweite
 * Versuch die Runde oder die Fassung noch einmal hoch.
 */
export async function writeDoc(app: App, doc: ActiveDoc, transform: Transform): Promise<WriteOutcome> {
  const { path } = doc.file;
  const last: { refused: Refused | null; before: string; after: string } = { refused: null, before: "", after: "" };
  try {
    await editNote(app, path, (text) => {
      const r = transform(text);
      Object.assign(last, r.ok ? { refused: null, before: text, after: r.text } : { refused: r });
      return r.ok ? r.text : null;
    });
    return last.refused ?? { ok: true };
  } catch (error) {
    if (last.refused) return last.refused;
    // Geschrieben ist geschrieben: eine Rücknahme träfe den neuen Stand, „nicht gesichert“ lüde zum Wiederholen ein.
    if (error instanceof NoteNotSavedError && error.cause instanceof NoteFieldRevertError) return { ok: false, reason: "unconfirmed", message: errorMessage(error) };
    if (error instanceof NoteNotSavedError) await replaceNote(app, path, last.after, last.before).catch(() => undefined);
    return { ok: false, reason: error instanceof NoteBusyError ? "busy" : error instanceof NoteNotSavedError ? "unsaved" : "write-failed", message: errorMessage(error) };
  }
}
