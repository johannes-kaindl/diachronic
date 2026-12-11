// vendored from obsidian-kit@0.149.0, src/apps/diachronic/obsidian/editor-io.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { MarkdownView, type App, type Editor, type TFile } from "obsidian";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";
import { diffReplaceSpan } from "../../../kit/replace-span";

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
  for (const leaf of app.workspace.getLeavesOfType("markdown")) {
    const view = leaf.view;
    if (view instanceof MarkdownView && view.file?.path === file.path && view.getMode() === "source") return { file, editor: view.editor };
  }
  return { file, editor: null };
}

export type WriteOutcome = { ok: true } | { ok: false; reason: string };
export type Transform = (text: string) => { ok: true; text: string } | { ok: false; reason: string };

/**
 * Der Text der Notiz aus der Quelle, über die `writeDoc` jetzt schriebe: der offene Quell-Editor, sonst der Vault.
 * Ein beim Zeichnen gemerkter Editor zählt nicht: sein Blatt kann seitdem in den Lesemodus gewechselt oder weitergezogen sein.
 */
export function readDoc(app: App, doc: ActiveDoc): Promise<string> {
  const editor = docFor(app, doc.file).editor;
  return editor ? Promise.resolve(editor.getValue()) : app.vault.read(doc.file);
}

/**
 * Schreibt das Ergebnis von `transform` in die Notiz. Ist sie im Bearbeitungsmodus offen, geschieht das als eine
 * Editor-Transaktion mit dem kleinsten Bereich (ein Undo-Schritt, Cursor und Scrollposition bleiben, solange sie außerhalb liegen);
 * sonst über `vault.process`, das den Inhalt atomar liest und schreibt. Im Lesemodus nie über den Editor: `replaceRange` verpufft dort.
 * Lehnt `transform` ab, wird nichts geschrieben.
 */
export async function writeDoc(app: App, doc: ActiveDoc, transform: Transform): Promise<WriteOutcome> {
  // Nie über `doc.editor`: gemerkt beim Zeichnen, verpufft ein `replaceRange` dorthin nach einem Wechsel in den Lesemodus lautlos (gemessen in Obsidian 1.15.1).
  const editor = docFor(app, doc.file).editor;
  if (editor) {
    const old = editor.getValue();
    const r = transform(old);
    if (!r.ok) return r;
    if (r.text === old) return { ok: true };
    const span = diffReplaceSpan(old, r.text);
    editor.transaction({ changes: [{ from: editor.offsetToPos(span.from), to: editor.offsetToPos(span.to), text: span.insert }] });
    return { ok: true };
  }
  let refusal: string | null = null;
  await app.vault.process(doc.file, (data) => {
    const r = transform(data);
    if (r.ok) return r.text;
    refusal = r.reason;
    return data;
  });
  return refusal === null ? { ok: true } : { ok: false, reason: refusal };
}
