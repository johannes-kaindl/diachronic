// vendored from obsidian-kit@0.171.0, src/apps/diachronic/core/settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { defaultLlmSettings, loadLlmSettings, type LlmSettings } from "../../../kit/llm-settings";
import { isPlainObject, nonEmptyString, validateSettings } from "../../../kit/settings_schema";

/** Wo geprüft wird: nur auf den Karten (A), auch mit Knöpfen im Text (B), auch im Fenster wie das Redline-PDF (C). Die Karten bleiben immer. */
export type ReviewView = "cards" | "inline" | "page";
export const REVIEW_VIEWS: readonly ReviewView[] = ["cards", "inline", "page"];

export interface DiachronicSettings {
  reviewView: ReviewView;
  /** LLM-Anbindung der KI-Korrektur (Endpunkte, Wahl, Anfrage-Einstellungen). */
  llm: LlmSettings;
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
  reviewView: "cards",
  llm: defaultLlmSettings({ defaultEndpoints: [] }),
};

/** Gespeicherte Werte über die Defaults; ein Wert vom falschen Typ fällt auf den Default zurück. `dropped` nennt, was an der LLM-Anbindung nicht lesbar war. */
export function loadSettingsReport(raw: unknown): { settings: DiachronicSettings; dropped: string[] } {
  const trimmed = nonEmptyString({ trim: true });
  // The two fields whose default is empty fall back to "", so the same check trims them; booleans pass the kit's shape check.
  const { llm: _llm, ...plain } = DEFAULT_SETTINGS;
  const read = validateSettings(plain, raw, {
    authorName: trimmed, standFolder: trimmed, commitFolder: trimmed,
    reviewView: (v: unknown, fallback: ReviewView) => (REVIEW_VIEWS.includes(v as ReviewView) ? (v as ReviewView) : fallback),
  });
  const stored = isPlainObject(raw) && isPlainObject(raw.llm) ? raw.llm : {};
  const llm = loadLlmSettings(stored, {}, { defaultEndpoints: [] });
  return { settings: { ...read, llm: llm.llm }, dropped: llm.dropped };
}

export function loadSettings(raw: unknown): DiachronicSettings {
  return loadSettingsReport(raw).settings;
}
