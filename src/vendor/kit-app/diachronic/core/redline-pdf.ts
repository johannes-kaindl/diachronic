// vendored from obsidian-kit@0.168.0, src/apps/diachronic/core/redline-pdf.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Das IR für „Redline-PDF“ und „Saubere Fassung“ (Spec § 13), direkt aus dem CriticMarkup der Notiz gebaut. Schreibt nichts.
// Nie im PDF: Frontmatter, Metadaten-Block, `%%`- und HTML-Kommentare, erledigte Kommentare, Pfade aus Wikilinks, Links und Einbettungen.
// Das PDF geht an Dritte: Bleibt außerhalb von Code etwas davon stehen, das sich nicht sicher zerlegen lässt, entsteht keines (`hidden-text`).
// Markdown-Auszeichnung im Text bleibt wörtlich stehen; nur Überschriften werden gesetzt. Jede Textzeile ist ein Absatz (wie die Leseansicht Zeilenumbrüche zeigt).
import type { Block, Inline, PdfComment } from "../../../kit/pdf/ir";
import { codeSpans, groupThreads, parseCritic, type CriticMark } from "../../../kit/critic-markup";
import type { ReviewStoreError } from "../../../kit/critic-review";
import { t } from "../../../kit/i18n";
import { splitDoc } from "./meta-zone";
import { diachronicReview } from "./review";
import type { DocMeta } from "./types";
import { baseName } from "../../../kit/rel-path";

export type PdfMode = "redline" | "clean";
/** Kopf des Redline-PDF; `date` ist schon für die Anzeige geschrieben. */
export interface PdfHead { name: string; meta: DocMeta; date: string }
export type PdfRefusal = ReviewStoreError | "hidden-text";
export type PdfBlocks = { ok: true; blocks: Block[] } | { ok: false; reason: PdfRefusal };

/** Die Farben der Oberfläche (Orange und Blau, Okabe-Ito), für weißes Papier abgedunkelt. Die Art trägt zusätzlich die Form. */
const DEL_COLOR = "#a34700";
const INS_COLOR = "#005a8c";
const MUTED = "#666666";
/** Was nach dem Zerlegen außerhalb von Code nicht mehr stehen darf. */
const LEFTOVER = /\{(?:\+\+|--|~~|==|>>)|<<\}|%%|<!--|\[\[|\]\((?!https?:|mailto:)|^ {0,3}\[[^\]\n]+\]:[ \t]*(?!https?:|mailto:)\S|<[a-z][^<>]*\s(?:src|href|hidden|style)\b/gim;
/** In einer Randnotiz zählen nur Pfade: ein bloßes `%%` darf dort stehen. */
const NOTE_PATHS = /\[\[|\]\((?!https?:|mailto:)|<[a-z][^<>]*\s(?:src|href)\b/i;
const HIDDEN_PAIRS = /%%[\s\S]*?%%|<!--[\s\S]*?-->/g;

interface Segment { kind: "same" | "del" | "ins"; text: string; comment?: PdfComment }

type Span = readonly [number, number];

/** Code nach derselben Regel, nach der die Marken gelesen werden. */
function code(text: string): Span[] {
  const { fenced, inline: ticks } = codeSpans(text);
  return [...fenced, ...ticks].sort((a, b) => a[0] - b[0]);
}

/** Schneidet `%%`- und HTML-Kommentare heraus; bei einem nie geschlossenen `null` (der Rest fiele sonst ungesagt weg). In Code und in einer Randnotiz öffnet nichts. */
function cutHidden(text: string): string | null {
  const notes = parseCritic(text, { skipFrontmatter: false }).marks.filter((m) => m.kind === "comment").map((m): Span => [m.start, m.end]);
  const safe = [...code(text), ...notes];
  const re = /%%|<!--/g;
  let out = "";
  let pos = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const at = m.index;
    const skip = safe.find(([from, to]) => from <= at && at < to);
    if (skip) { re.lastIndex = skip[1]; continue; }
    const close = m[0] === "%%" ? "%%" : "-->";
    const end = text.indexOf(close, at + m[0].length);
    if (end < 0) return null;
    out += text.slice(pos, at);
    pos = end + close.length;
    re.lastIndex = pos;
  }
  return out + text.slice(pos);
}

/** Der letzte Teil eines Pfads, ohne `.md`. */
const leaf = (path: string): string => baseName(path).replace(/\.md$/i, "");

/** Von Links bleibt, was man liest: beim Wikilink der Anzeigetext, sonst der Name ohne Pfad und Abschnitt; beim Link auf eine Datei im Vault sein Text. Einbettungen entfallen. Web-Adressen bleiben. */
function displayLinks(text: string): string {
  const shorten = (s: string): string => s
    .replace(/!\[\[[^[\]{}\n]*\]\]|!\[[^[\]\n]*\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "")
    .replace(/\[\[([^[\]{}\n]+)\]\]/g, (_all, inner: string) => {
      const bar = inner.indexOf("|");
      if (bar >= 0) return inner.slice(bar + 1);
      const [path = "", ...anchor] = inner.split("#");
      return leaf(path) || anchor.join(" ");
    })
    .replace(/\[([^[\]\n]*)\]\((?!https?:|mailto:)(?:[^()\n]|\([^()\n]*\))*\)/g, "$1");
  let out = "";
  let pos = 0;
  for (const [from, to] of code(text)) {
    out += shorten(text.slice(pos, from)) + text.slice(from, to);
    pos = to;
  }
  return out + shorten(text.slice(pos));
}

/** Ob im gedruckten Text außerhalb von Code noch eine Marke, ein versteckter Kommentar oder ein Wikilink steht. */
function leftover(text: string): boolean {
  const safe = code(text);
  return [...text.matchAll(LEFTOVER)].some((m) => !safe.some(([from, to]) => from <= m.index && m.index < to));
}

/** Eine Randnotiz IN einer Marke: CriticMarkup kennt keine Verschachtelung, sie stünde sonst wörtlich im Text. */
const unnest = (text: string): string => text.replace(/\{>>[\s\S]*?<<\}/g, "");

/** Der Text der Notiz ohne alles, was nie gedruckt wird. */
function printable(text: string): { ok: true; text: string } | { ok: false; reason: PdfRefusal } {
  const model = diachronicReview.readReview(text);
  if ("error" in model) return { ok: false, reason: model.error };
  const split = splitDoc(text);
  if (!split.ok) return split;
  let body = split.parts.body;
  const done = model.threads.filter((th) => th.resolved).flatMap((th) => th.comments.map((c) => c.mark));
  for (const m of done.sort((a, b) => b.start - a.start)) body = body.slice(0, m.start) + body.slice(m.end);
  const tail = split.parts.tail.trim() === "" ? "" : `\n${split.parts.tail}`;
  const visible = cutHidden(body + tail);
  return visible === null ? { ok: false, reason: "hidden-text" } : { ok: true, text: displayLinks(visible) };
}

function segments(text: string): Segment[] {
  const { marks } = parseCritic(text, { skipFrontmatter: false });
  // Ein Faden (Kommentar samt Antworten) ist eine Randnotiz; sie hängt an der berührten Marke, sonst an ihrer eigenen Stelle.
  const notes = new Map<CriticMark, PdfComment>();
  for (const thread of groupThreads(marks)) {
    const at = thread.anchor ?? thread.comments[0];
    if (at) notes.set(at, { text: thread.comments.map((c) => c.text.replace(HIDDEN_PAIRS, "")).join(" — ") });
  }
  const out: Segment[] = [];
  let pos = 0;
  for (const m of marks) {
    const comment = notes.get(m);
    const push = (kind: Segment["kind"], s: string): void => { out.push({ kind, text: unnest(s), ...(comment ? { comment } : {}) }); };
    out.push({ kind: "same", text: text.slice(pos, m.start) });
    if (m.kind === "insertion") push("ins", m.text);
    else if (m.kind === "deletion") push("del", m.text);
    else if (m.kind === "substitution") { push("del", m.text); push("ins", m.replacement ?? ""); }
    else if (m.kind === "highlight") push("same", m.text);
    else if (comment) push("same", "");
    pos = m.end;
  }
  out.push({ kind: "same", text: text.slice(pos) });
  return out;
}

function inline(seg: Segment, text: string): Inline {
  const look = seg.kind === "del" ? { strike: true, color: DEL_COLOR } : seg.kind === "ins" ? { underline: true, color: INS_COLOR } : {};
  return { text, ...look, ...(seg.comment ? { comment: seg.comment } : {}) };
}

/** Eine Zeile als Block; eine Zeile ohne Text und ohne Randnotiz entfällt. */
function lineBlock(runs: Inline[]): Block | null {
  const line = runs.map((r) => r.text).join("");
  if (line.trim() === "" && !runs.some((r) => r.comment)) return null;
  const heading = /^ {0,3}(#{1,6})[ \t]+/.exec(line);
  if (!heading) return { type: "paragraph", inlines: runs };
  let cut = heading[0].length;
  const inlines = runs.flatMap((r) => {
    const rest = r.text.slice(cut);
    cut = Math.max(0, cut - r.text.length);
    return rest === "" && !r.comment ? [] : [{ ...r, text: rest }];
  });
  return { type: "heading", level: (heading[1]?.length ?? 1) as 1 | 2 | 3 | 4 | 5 | 6, inlines };
}

function body(list: readonly Segment[]): Block[] {
  const blocks: Block[] = [];
  let runs: Inline[] = [];
  const flush = (): void => { const b = lineBlock(runs); if (b) blocks.push(b); runs = []; };
  for (const seg of list) {
    seg.text.split(/\r?\n/).forEach((part, i) => {
      if (i > 0) flush();
      // Die leere Stelle eines Kommentars ohne Abschnitt trägt nur die Ziffer.
      if (part !== "" || (seg.comment && seg.text === "")) runs.push(inline(seg, part));
    });
  }
  flush();
  return blocks;
}

function header(head: PdfHead): Block[] {
  const { version, round } = head.meta;
  const line = version === null ? t("pdf.metaDraft", round, head.date) : t("pdf.meta", version, round, head.date);
  return [
    { type: "heading", level: 1, inlines: [{ text: head.name }] },
    { type: "paragraph", inlines: [{ text: line, color: MUTED }] },
  ];
}

/** Redline: Löschungen durchgestrichen, Einfügungen unterstrichen, Kommentare am Rand. Sauber: alle offenen Vorschläge angenommen, ohne Kommentare. */
export function pdfBlocks(text: string, mode: PdfMode, head: PdfHead | null): PdfBlocks {
  const source = printable(text);
  if (!source.ok) return source;
  const all = segments(source.text);
  const shown = mode === "redline" ? all : all.filter((s) => s.kind !== "del").map((s): Segment => ({ kind: "same", text: s.text }));
  if (leftover(shown.map((s) => s.text).join("")) || shown.some((s) => s.comment && NOTE_PATHS.test(s.comment.text))) return { ok: false, reason: "hidden-text" };
  return { ok: true, blocks: [...(head ? header(head) : []), ...body(shown)] };
}
