// vendored from obsidian-kit@0.172.0, src/apps/diachronic/core/doc-meta.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { parseFrontmatter } from "../../../kit/frontmatter";
import { isValidPluginId } from "../../../kit/plugin-id";
import { patchFrontmatter, type FrontmatterPatchResult } from "../../../kit/frontmatter-patch";
import { quietHead, quietValue, unquietValue, type ParseYaml } from "../../../kit/quiet-marks";
import { FM_KEYS, type DocMeta, type DocStatus } from "./types";

const STATUSES: readonly DocStatus[] = ["draft", "in-review", "released"];

function isStatus(v: unknown): v is DocStatus {
  return typeof v === "string" && (STATUSES as readonly string[]).includes(v);
}

/** Die Diachronic-Felder einer Notiz; `null`, wenn keine `diachronic-id` da ist (dann gehört die Notiz nicht zu Diachronic). */
export function readDocMeta(text: string): DocMeta | null {
  const data = parseFrontmatter(text).data;
  const id = data[FM_KEYS.id];
  if (typeof id !== "string" || !isValidPluginId(id.trim())) return null;
  const version = unquietValue(data[FM_KEYS.version]);
  const round = Number(data[FM_KEYS.round]);
  const status = data[FM_KEYS.status];
  const who = unquietValue(data[FM_KEYS.participants]) as string | string[] | undefined;
  return {
    id: id.trim(),
    version: typeof version === "string" && version !== "" ? version : null,
    round: Number.isInteger(round) && round >= 1 ? round : 1,
    status: isStatus(status) ? status : "draft",
    participants: Array.isArray(who) ? who : typeof who === "string" && who !== "" ? [who] : [],
  };
}

/**
 * Schreibt die Felder chirurgisch: fremde Zeilen und Zeilenenden bleiben byte-gleich, neue Schlüssel kommen in der Reihenfolge von
 * `FM_KEYS` ans Ende. Ohne `version` (noch nie freigegeben) wird der Schlüssel nicht angelegt. Eine Notiz ohne Frontmatter bekommt
 * nur mit `create` einen Block. `version` und `participants` stehen als Text in der Notiz (`quietValue`); `plain` schreibt sie im
 * Wortlaut, für die Fassung, die an die Gegenseite geht.
 */
export function writeDocMeta(text: string, meta: DocMeta, opts: { create?: boolean; plain?: boolean } = {}): FrontmatterPatchResult {
  const held = (v: unknown): unknown => (opts.plain === true ? v : quietValue(v));
  const set: Record<string, string | number | string[]> = { [FM_KEYS.id]: meta.id };
  if (meta.version !== null) set[FM_KEYS.version] = held(meta.version) as string;
  set[FM_KEYS.round] = meta.round;
  set[FM_KEYS.status] = meta.status;
  set[FM_KEYS.participants] = held(meta.participants) as string[];
  return patchFrontmatter(text, { set, create: opts.create === true });
}

/** Der Kopf einer Notiz, in die eine übernommene Fassung geschrieben wird: die Diachronic-Felder bleiben Text, alles andere Byte für Byte. */
export const quietDocHead = (text: string, parse: ParseYaml): string => quietHead(text, Object.values(FM_KEYS), parse);

/** Der Text, wie er verglichen wird: Schutz und Schreibweise von `version` und `participants` zählen nicht als Änderung. */
export function comparableDoc(text: string): string {
  const meta = readDocMeta(text);
  if (meta === null) return text;
  const set: Record<string, string | string[]> = { [FM_KEYS.participants]: quietValue(meta.participants) as string[] };
  if (meta.version !== null) set[FM_KEYS.version] = quietValue(meta.version);
  const r = patchFrontmatter(text, { set, onlyExisting: true });
  return r.ok ? r.content : text;
}
