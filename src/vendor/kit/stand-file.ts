// vendored from obsidian-kit@0.178.0, src/pure/stand-file.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * stand-file — ein gespeicherter Stand (code-kit `version-chain`) als Markdown-Datei.
 *
 * Die Datei ist `.md`, weil nur Markdown ohne Zusatzschalter per Sync aufs Telefon kommt. Als Notiz sichtbar bleibt sie harmlos,
 * weil der ganze Stand als EINE JSON-Zeile in einem eingezäunten Block steht: Links, Tags, Aufgaben, Überschriften und `%%`
 * darin zählt Obsidian nicht, und Zeilenumbrüche des Notiztextes sind in JSON als `\n` geschrieben, so dass keine Zeile des
 * Textes einen Zaun beenden kann. Kein Frontmatter. `<%` steht darin als `\u003c%`: Werkzeuge, die den Rohtext neuer Notizen danach
 * durchsuchen, finden nichts, und JSON liest wieder genau `<%`.
 *
 * Aufbau (die Zeilen des Blocks sind fest):
 *
 *     Kurzer Hinweis für Menschen.
 *
 *     ```<Zaunname>
 *     sha256 <Prüfsumme der nächsten Zeile>
 *     {"meta":…,"form":"full","text":…}
 *     ```
 *
 * Schreibende Plugins (Linter beim Speichern, Templater beim Anlegen) sehen die Datei als Notiz. Die Prüfsumme deckt die
 * Nutzlast; zusätzlich muss die Datei ihrer eigenen kanonischen Darstellung gleichen (bis auf Zeilenende und Leerraum am Ende).
 * Eine Abweichung wird gemeldet, der Stand trotzdem geliefert: still verwerfen wäre der teurere Fehler, und die Texte der
 * Kette prüft `reconstruct` weiter gegen ihre eigenen Hashes.
 *
 * Aus der App `diachronic`; Zaunname und Hinweis bestimmt der Träger (`StandFileFormat`).
 */
import { escapeRegExp } from "./regexp-escape";
import { sha256HexUtf8 } from "./sha256";
import { parseStand, serializeStand, type StoredStand } from "./version-chain";

/** Dateiendung der Stände: nur Markdown kommt ohne den Sync-Schalter „Andere Dateitypen synchronisieren“ aufs Telefon. */
export const STAND_EXT = "md";

export interface StandFileFormat {
  /** Name des Zauns um den Stand, je Träger eigen (z. B. `diachronic-stand`). Steht in bestehenden Dateien: nie ändern. */
  fence: string;
  /** Eine Zeile Hinweis für Menschen am Dateianfang. Geht in den Vergleich `foreign` ein: nie ändern. */
  hint: string;
}

export type StandFileProblem =
  /** Kein lesbarer Stand: Block fehlt, Nutzlast ist kein Stand. */
  | "unreadable"
  /** Die Prüfsumme fehlt oder passt nicht zur Nutzlast: der Inhalt wurde nach dem Schreiben verändert. */
  | "checksum"
  /** Nutzlast stimmt, aber die Datei trägt Fremdes (Frontmatter, Text davor oder danach) oder weicht sonst von der Darstellung ab. */
  | "foreign";

export interface StandFileRead {
  stand: StoredStand | null;
  problems: StandFileProblem[];
}

const fileOf = (payload: string, format: StandFileFormat): string => `${format.hint}\n\n\`\`\`${format.fence}\nsha256 ${sha256HexUtf8(payload)}\n${payload}\n\`\`\`\n`;

/** Der Inhalt der Datei für diesen Stand. */
export function renderStandFile(stand: StoredStand, format: StandFileFormat): string {
  // `<` steht in JSON nur in Zeichenketten, und ein `\` davor ist immer schon als `\\` geschrieben: Das Escape gilt an jeder Stelle.
  return fileOf(serializeStand(stand).replaceAll("<%", "\\u003c%"), format);
}

export function readStandFile(raw: string, format: StandFileFormat): StandFileRead {
  const text = raw.replace(/\r\n?/g, "\n");
  const block = new RegExp(`^\`\`\`${escapeRegExp(format.fence)}\\n([^\\n]*)\\n([^\\n]*)\\n\`\`\`[ \\t]*$`, "m");
  const m = block.exec(text);
  const stand = m && m[2] !== undefined ? parseStand(m[2]) : null;
  if (!m || !stand) return { stand: null, problems: ["unreadable"] };
  const problems: StandFileProblem[] = [];
  const declared = /^sha256 ([0-9a-f]{64})\s*$/.exec(m[1] ?? "");
  const intact = declared !== null && declared[1] === sha256HexUtf8(m[2] ?? "");
  if (!intact) problems.push("checksum");
  // Ältere Dateien tragen `<%` offen in der Zeile. Auch sie sind unverändert.
  else if (![renderStandFile(stand, format), fileOf(serializeStand(stand), format)].some((own) => own.trimEnd() === text.trimEnd())) problems.push("foreign");
  return { stand, problems };
}
