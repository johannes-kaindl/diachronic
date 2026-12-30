// vendored from obsidian-kit@0.172.0, src/obsidian/run-reported.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Startet aus einem Klick oder Befehl heraus eine Handlung, deren Ergebnis niemand abwartet. Scheitert sie, sagt das ein Hinweis mit dem Text des Fehlers, statt dass die Handlung still endet
// (etwa `NoteBusyError` aus `readNoteText`: sein Text nennt die Notiz). Herkunft: diachronic (Welle 50, Schreibweg).
import { Notice } from "obsidian";
import { errorMessage } from "../kit/error-message";

/** Läuft `run` und zeigt einen Wurf oder eine Ablehnung als Hinweis. */
export function runReported(run: () => unknown): void {
  // `run` läuft sofort, nicht erst im nächsten Schritt; ein Wurf darin wird zur Ablehnung.
  void new Promise((resolve) => { resolve(run()); }).catch((error: unknown) => { new Notice(errorMessage(error)); });
}
