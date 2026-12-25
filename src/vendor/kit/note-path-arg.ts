// vendored from code-kit@0.148.1, src/ts/pure/note-path-arg.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** A note path from a tool argument (a model calls with values it made up): when it stays inside the vault and names a Markdown file it comes back as given, only
 *  trimmed, otherwise `null`. Nothing is rewritten, no path is repaired.
 *
 *  Refused: no text, `..`, absolute paths, a backslash (whatever `checkRelPath` refuses), control characters, an ending other than `.md`, and every segment that starts with
 *  `.` (`.obsidian` and other hidden folders).
 *
 *  Origin: diachronic's tools for Koda (Welle 48), via obsidian-kit `src/pure/note-path-arg.ts` (Welle 50). Pure. */
import { checkRelPath } from "./rel-path";

/** Below U+0020, or U+007F: no note has one in its name, and a line break would forge a second line wherever the path is shown. */
const hasControl = (s: string): boolean => [...s].some((ch) => ch < " " || ch === "\u007f");

export function notePathArg(raw: unknown): string | null {
  if (typeof raw !== "string" || hasControl(raw.trim())) return null;
  const r = checkRelPath(raw.trim());
  if (!r.ok) return null;
  if (!r.path.toLowerCase().endsWith(".md")) return null;
  if (r.segments.some((s) => s.startsWith("."))) return null;
  return r.path;
}
