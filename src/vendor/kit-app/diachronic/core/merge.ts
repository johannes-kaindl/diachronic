// vendored from obsidian-kit@0.164.4, src/apps/diachronic/core/merge.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Drei-Wege-Zusammenführen zweier Fassungen einer Notiz (Spec § 10.2): was sich nicht überschneidet, wird übernommen; überlappende Stellen kommen in zwei Fassungen zurück,
// aus denen der Markierweg (`markRound`) Vorschläge macht. Verglichen wird zeilenweise und, wo beide Seiten dieselben Zeilen anfassen, darin wortweise (Marken, Code, Links
// und Adressen sind je eine Einheit); in Frontmatter und hinter dem Metadaten-Block nur zeilenweise. Im Zweifel wird nicht zusammengeführt, sondern mit Grund abgelehnt.
import { codeSpans, parseCritic } from "../../../kit/critic-markup";
import { diffTokens, tokenizeWords, type WordChange, type WordToken } from "../../../kit/word-diff";
import { readDocMeta, writeDocMeta } from "./doc-meta";
import { splitDoc, type DocParts } from "./meta-zone";
import type { DocMeta, ZoneEntry } from "./types";

/** `moved`: Zeilen wurden verschoben. `unclear`: nicht sicher zusammenführbar. */
export type MergeRefusal = "moved" | "unclear";

export type MergeResult =
  | { ok: false; why: MergeRefusal }
  /** `ours` und `theirs` sind derselbe zusammengeführte Körper und unterscheiden sich nur an den `conflicts` Stellen. */
  | { ok: true; parts: DocParts; ours: string; theirs: string; conflicts: number };

const UNITS = /!?\[\[[^\]\n]*\]\]|!?\[[^\]\n]*\]\([^)\n]*\)|https?:\/\/[^\s)>\]]+/g;

type Tokenizer = (text: string) => WordToken[];

/** Code und Marken: an ihren Rändern darf kein Schnitt durch sie gehen. */
function protectedSpans(text: string): Array<readonly [number, number]> {
  const { fenced, inline } = codeSpans(text);
  return [...fenced, ...inline, ...parseCritic(text, { skipFrontmatter: false }).marks.map((m) => [m.start, m.end] as const)];
}

/** Stücke, die eine Spanne gemeinsam berührt, werden eins. */
function glue(text: string, pieces: Iterable<WordToken>, spans: Array<readonly [number, number]>): WordToken[] {
  spans.sort((a, b) => a[0] - b[0]);
  const out: WordToken[] = [];
  let next = 0;
  let open: { token: WordToken; end: number } | null = null;
  for (const piece of pieces) {
    if (open && piece.start < open.end) {
      open.token.text = text.slice(open.token.start, piece.end);
      open.token.end = piece.end;
    } else {
      open = null;
    }
    while ((spans[next]?.[1] ?? Infinity) <= piece.start) next++;
    let end = 0;
    for (let i = next; (spans[i]?.[0] ?? Infinity) < piece.end; i++) end = Math.max(end, spans[i]?.[1] ?? 0);
    if (open) { open.end = Math.max(open.end, end); continue; }
    const token = { ...piece };
    out.push(token);
    if (end > 0) open = { token, end };
  }
  return out;
}

const words: Tokenizer = (text) => glue(text, tokenizeWords(text), [...protectedSpans(text), ...Array.from(text.matchAll(UNITS), (m) => [m.index, m.index + m[0].length] as const)]);

const lines: Tokenizer = (text) => glue(text, Array.from(text.matchAll(/[^\n]*\n|[^\n]+$/g), (m): WordToken => ({ text: m[0], start: m.index, end: m.index + m[0].length, kind: "word" })), protectedSpans(text));

interface Edit extends WordChange { side: 0 | 1 }

/** Überlappen heißt: gemeinsame Zeichen der Basis oder derselbe Ansatzpunkt. Bloß aneinanderstoßende Änderungen überlappen nicht. */
const overlaps = (a: Edit, b: Edit): boolean => a.side !== b.side && (a.oldStart === b.oldStart || (a.oldStart < b.oldEnd && b.oldStart < a.oldEnd));

interface Merged { ours: string; theirs: string; conflicts: number }

/** Die Änderungen beider Seiten, gruppiert, wo sie sich überschneiden; `null`, wenn der Vergleich nur grob wäre (sehr lange Texte). */
function clustered(base: string, sides: readonly [string, string], tokenize: Tokenizer, meet = overlaps): Edit[][] | null {
  const baseTokens = tokenize(base);
  const edits: Edit[] = [];
  for (const side of [0, 1] as const) {
    const d = diffTokens(baseTokens, tokenize(sides[side]), { mergeGapTokens: 0 });
    if (!d.exact) return null;
    for (const c of d.changes) edits.push({ ...c, side });
  }
  edits.sort((a, b) => a.oldStart - b.oldStart || a.oldEnd - b.oldEnd);
  const clusters: Edit[][] = [];
  for (const edit of edits) {
    const last = clusters[clusters.length - 1];
    if (last?.some((e) => meet(e, edit))) last.push(edit);
    else clusters.push([edit]);
  }
  return clusters;
}

/** Ob eine Seite Zeilen an eine andere Stelle gesetzt hat: dann weiß niemand, wohin eine Änderung der anderen Seite gehört. */
function moved(base: string, sides: readonly [string, string], clusters: readonly Edit[][]): boolean {
  const content = (s: string): string[] => s.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  return ([0, 1] as const).some((side) => {
    const own = clusters.flat().filter((e) => e.side === side);
    const gone = new Set(own.flatMap((e) => content(base.slice(e.oldStart, e.oldEnd))));
    return own.some((e) => content(sides[side].slice(e.newStart, e.newEnd)).some((l) => gone.has(l)));
  });
}

/** Die gruppierten Änderungen angewandt. `both` entscheidet eine Gruppe, die beide Seiten angefasst haben. */
function apply(base: string, sides: readonly [string, string], clusters: readonly Edit[][], both: (part: string, a: string, b: string) => Merged | null): Merged | null {
  let ours = "";
  let theirs = "";
  let pos = 0;
  let conflicts = 0;
  for (const cluster of clusters) {
    const from = Math.min(...cluster.map((e) => e.oldStart));
    const to = Math.max(...cluster.map((e) => e.oldEnd));
    const render = (side: 0 | 1): string | null => {
      const own = cluster.filter((e) => e.side === side);
      if (own.length === 0) return null;
      let text = "";
      let at = from;
      for (const e of own) {
        text += base.slice(at, e.oldStart) + sides[side].slice(e.newStart, e.newEnd);
        at = e.oldEnd;
      }
      return text + base.slice(at, to);
    };
    const a = render(0);
    const b = render(1);
    const part = a !== null && b !== null && a !== b ? both(base.slice(from, to), a, b) : { ours: a ?? b ?? "", theirs: a ?? b ?? "", conflicts: 0 };
    if (!part) return null;
    const gap = base.slice(pos, from);
    ours += gap + part.ours;
    theirs += gap + part.theirs;
    conflicts += part.conflicts;
    pos = to;
  }
  return { ours: ours + base.slice(pos), theirs: theirs + base.slice(pos), conflicts };
}

/** Innerhalb derselben Zeilen: wortweise. Eine Seite, die die Stelle ganz entfernt hat, während die andere sie änderte, ist nicht zu entscheiden. */
function byWords(part: string, a: string, b: string): Merged | null {
  if (part !== "" && (a === "" || b === "")) return null;
  const clusters = clustered(part, [a, b], words);
  return clusters && apply(part, [a, b], clusters, (_base, x, y) => ({ ours: x, theirs: y, conflicts: 1 }));
}

/** Zwei Fassungen gegen ihre gemeinsame Basis: erst zeilen-, dann wortweise. */
function threeWay(base: string, sides: readonly [string, string]): Merged | MergeRefusal {
  if (sides[0] === sides[1] || sides[1] === base) return { ours: sides[0], theirs: sides[0], conflicts: 0 };
  if (sides[0] === base) return { ours: sides[1], theirs: sides[1], conflicts: 0 };
  const clusters = clustered(base, sides, lines);
  if (!clusters) return "unclear";
  if (moved(base, sides, clusters)) return "moved";
  return apply(base, sides, clusters, byWords) ?? "unclear";
}

/** Wo kein Vorschlag stehen kann, zählt schon Aneinanderstoßen: sonst rutscht etwa ein neuer Listenpunkt still unter den Schlüssel davor. */
const touches = (a: Edit, b: Edit): boolean => overlaps(a, b) || (a.side !== b.side && (a.oldEnd === b.oldStart || b.oldEnd === a.oldStart));

/** Ein Teil, der nicht markierbar ist (Frontmatter, Text hinter dem Block): zusammengeführt nur ohne Überschneidung, sonst `null`. */
function unmarkable(base: string, ours: string, theirs: string): string | null {
  if (ours === theirs || theirs === base) return ours;
  if (ours === base) return theirs;
  const clusters = clustered(base, [ours, theirs], lines, touches);
  const m = clusters && apply(base, [ours, theirs], clusters, () => null);
  return m ? m.ours : null;
}

/** Ein Feld gegen die Basis: geändert hat es höchstens eine Seite (oder beide gleich), sonst `undefined`. */
function pick<T>(base: T, ours: T, theirs: T): T | undefined {
  if (ours === theirs || theirs === base) return ours;
  return ours === base ? theirs : undefined;
}

const duplicateKey = (head: string): boolean => {
  const keys = head.split("\n").flatMap((l) => /^([^\s#:-][^:]*):(\s|$)/.exec(l)?.[1] ?? []);
  return new Set(keys).size !== keys.length;
};

/** Einträge beider Seiten gegen die Basis: was eine Seite entfernt oder geändert hat, gilt; hat die andere denselben anders behandelt, `null`. */
function mergeEntries(base: readonly ZoneEntry[], ours: readonly ZoneEntry[], theirs: readonly ZoneEntry[]): ZoneEntry[] | null {
  const byId = (list: readonly ZoneEntry[]): Map<string, ZoneEntry> => new Map(list.map((e) => [e.id, e]));
  const [was, a, b] = [byId(base), byId(ours), byId(theirs)];
  const json = (e: ZoneEntry | undefined): string => (e ? JSON.stringify(e) : "");
  const out: ZoneEntry[] = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const chosen = pick(json(was.get(id)), json(a.get(id)), json(b.get(id)));
    if (chosen === undefined) return null;
    const entry = chosen === json(a.get(id)) ? a.get(id) : b.get(id);
    if (entry) out.push(entry);
  }
  return out;
}

export function mergeNotes(base: string, current: string, incoming: string): MergeResult {
  const refused: MergeResult = { ok: false, why: "unclear" };
  const crlf = current.includes("\r\n");
  const [b, c, i] = [base, current, incoming].map((s) => splitDoc(s.replace(/\r\n/g, "\n")));
  const baseMeta = readDocMeta(base);
  const theirsMeta = readDocMeta(incoming);
  const oursMeta = readDocMeta(current);
  if (!b?.ok || !c?.ok || !i?.ok || !baseMeta || !theirsMeta || !oursMeta) return refused;
  if ([b, c, i].some((s) => duplicateKey(s.parts.head))) return refused;
  const version = pick(baseMeta.version, oursMeta.version, theirsMeta.version);
  const status = pick(baseMeta.status, oursMeta.status, theirsMeta.status);
  if (version === undefined || status === undefined) return refused;
  const meta: DocMeta = {
    ...oursMeta,
    version,
    status,
    round: Math.max(theirsMeta.round, oursMeta.round),
    participants: [...new Set([...oursMeta.participants, ...theirsMeta.participants])],
  };
  // Die Diachronic-Felder vorweg gleichziehen: sie sind oben entschieden.
  const [bh, ch, ih] = [b, c, i].map((s) => writeDocMeta(s.parts.head, meta));
  if (!bh?.ok || !ch?.ok || !ih?.ok) return refused;
  const head = unmarkable(bh.content, ch.content, ih.content);
  const tail = unmarkable(b.parts.tail, c.parts.tail, i.parts.tail);
  const entries = mergeEntries(b.parts.entries, c.parts.entries, i.parts.entries);
  // Auch zusammengesetzt darf kein Schlüssel doppelt stehen.
  if (head === null || duplicateKey(head) || tail === null || entries === null) return refused;
  const body = threeWay(b.parts.body, [c.parts.body, i.parts.body]);
  if (typeof body === "string") return { ok: false, why: body };
  const eol = (s: string): string => (crlf ? s.replace(/\n/g, "\r\n") : s);
  return {
    ok: true,
    parts: { head: eol(head), body: eol(body.ours), tail: eol(tail), entries },
    ours: eol(body.ours),
    theirs: eol(body.theirs),
    conflicts: body.conflicts,
  };
}
