// vendored from obsidian-kit@0.159.2, src/pure/note-path-arg.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** note-path-arg — ein Notiz-Pfad aus einem Werkzeug-Argument (ein Modell ruft mit frei erfundenen Werten auf): bleibt er im Vault und nennt er eine
 *  Markdown-Datei, kommt er unverändert (nur getrimmt) zurück, sonst `null`. Nichts wird umgeschrieben, kein Pfad „repariert“.
 *  Abgelehnt: kein Text, `..`, absolute Pfade, Backslash, Steuerzeichen (alles, was `checkRelPath` ablehnt), andere Endung als `.md`, und jeder Abschnitt, der
 *  mit `.` beginnt (`.obsidian` und andere verborgene Ordner). Herkunft: diachronic Koda-Werkzeuge (Welle 48); ein Fremdaufrufer braucht dieselbe Prüfung. */
import { checkRelPath } from "./rel-path";

export function notePathArg(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const r = checkRelPath(raw.trim());
  if (!r.ok) return null;
  if (!r.path.toLowerCase().endsWith(".md")) return null;
  if (r.segments.some((s) => s.startsWith("."))) return null;
  return r.path;
}
