// vendored from obsidian-kit@0.161.0, src/apps/diachronic/core/settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { nonEmptyString, validateSettings } from "../../../kit/settings_schema";

export interface DiachronicSettings {
  /** Autor der Vorschläge und Kommentare; leer, bis die Person ihn einträgt. */
  authorName: string;
  /** Ordner der Stände im Vault (kein Punkt am Anfang: Sync überspringt Punkt-Ordner). */
  standFolder: string;
  /** Ordner der Commit-Notizen (eine Notiz je Stand, `commit-note.ts`); leer heißt: `Stand notes` neben dem Stände-Ordner (`commitFolderOf`). */
  commitFolder: string;
  hideStandFolder: boolean;
  /** Farbe je Autor statt je Art (Spec § 2 Punkt 12), standardmäßig aus. */
  colorByAuthor: boolean;
  /** Die einmalige Frage nach „Ausgeschlossene Dateien“ ist gestellt (beim ersten Anlegen des Stände-Ordners). */
  exclusionOffered: boolean;
}

export const DEFAULT_SETTINGS: DiachronicSettings = {
  authorName: "",
  standFolder: "Diachronic",
  commitFolder: "",
  hideStandFolder: true,
  colorByAuthor: false,
  exclusionOffered: false,
};

/** Gespeicherte Werte über die Defaults; ein Wert vom falschen Typ fällt auf den Default zurück. */
export function loadSettings(raw: unknown): DiachronicSettings {
  const trimmed = nonEmptyString({ trim: true });
  // The two fields whose default is empty fall back to "", so the same check trims them; booleans pass the kit's shape check.
  return validateSettings(DEFAULT_SETTINGS, raw, { authorName: trimmed, standFolder: trimmed, commitFolder: trimmed });
}
