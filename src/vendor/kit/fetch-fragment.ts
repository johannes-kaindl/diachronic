// vendored from obsidian-kit@0.164.4, src/pure/fetch-fragment.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** fetch-fragment — grobe Abbruchgrenze für Text eines Modells, der in eine Notiz geschrieben wird: kommt darin ein Fragment vor, aus dem beim Rendern ein Abruf werden kann
 *  (Bild, Einbettung, Link-Ziel, Adresse, Tag, der lädt), ist der Text abzulehnen. Herkunft: diachronic Koda-Werkzeuge (Welle 48, review-2: Fernbild im Vorschlags- oder Kommentartext
 *  ist ein Abflussweg bei Prompt-Injektion). Gegenstück zu `neutralizeModelMarkdown` (das entschärft, dies lehnt ab); ein Fremdaufrufer wie koda-agent, der Modelltext schreibt, nimmt es mit. */

/** Fragmente, aus denen beim Rendern ein Abruf werden kann: Bild und Einbettung (`![`), Ziel eines Links oder Bildes (`](`), Referenz-Definition (`]:`), jede Adresse (`//`, `://`, auch ohne Schrägstriche `http:`, `https:`, und `\\`), `data:`, die Tags und
 *  Attribute, die laden (`<img`, `<iframe`, `<object`, `<embed`, `<svg`, `src=`, `srcset=`, `url(`) und `<` vor Buchstabe, `/` oder `!`. Feste Zeichenfolgen nach Faltung von Leerraum und Kleinschreibung,
 *  ohne Rücksicht auf Zeilenumbrüche: ein Regex über Markdown wird nicht dicht (CORE-DATA-04), also irrt die Prüfung Richtung Ablehnen. */
const FETCH_FRAGMENTS: readonly string[] = ["![", "](", "]:", "//", "http:", "https:", "\\", "data:", "<img", "<iframe", "<object", "<embed", "<svg", "src=", "srcset=", "url("];
export function hasFetchFragment(text: string): boolean {
  const t = text.toLowerCase().replace(/\s+/g, " ");
  return FETCH_FRAGMENTS.some((f) => t.includes(f)) || /<[a-z/!]/.test(t);
}
