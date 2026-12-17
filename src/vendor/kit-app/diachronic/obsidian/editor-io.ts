// vendored from obsidian-kit@0.159.2, src/apps/diachronic/obsidian/editor-io.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App, Editor, TFile } from "obsidian";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";
import { sourceEditor, obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { editAtomic, readNoteText } from "../../../kit/note-edit";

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

export type WriteOutcome = { ok: true } | { ok: false; reason: string };
export type Transform = (text: string) => { ok: true; text: string } | { ok: false; reason: string };

/**
 * Der Text der Notiz aus der Quelle, über die `writeDoc` jetzt schriebe: der offene Quell-Editor, sonst der Vault.
 * Ein beim Zeichnen gemerkter Editor zählt nicht: sein Blatt kann seitdem in den Lesemodus gewechselt oder weitergezogen sein.
 */
export function readDoc(app: App, doc: ActiveDoc): Promise<string> {
  return readNoteText(obsidianWritePorts(app), doc.file.path);
}

/**
 * Schreibt das Ergebnis von `transform` in die Notiz (Kit `editAtomic`): im Bearbeitungsmodus als ein Undo-Schritt mit dem kleinsten
 * Bereich, sonst über `vault.process`. Lehnt `transform` ab, wird nichts geschrieben; scheitert das Schreiben, ist es `write-failed`.
 */
export async function writeDoc(app: App, doc: ActiveDoc, transform: Transform): Promise<WriteOutcome> {
  const result = await editAtomic<WriteOutcome>(obsidianWritePorts(app), doc.file.path, (text) => {
    const r = transform(text);
    return r.ok ? { outcome: { ok: true }, next: r.text } : { outcome: r, next: null };
  }, { persistWaitMs: 0 });
  if (result.kind === "done") return result.outcome;
  console.error("diachronic: the note could not be written", result.error);
  return { ok: false, reason: "write-failed" };
}
