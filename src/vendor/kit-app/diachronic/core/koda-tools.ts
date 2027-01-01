// vendored from obsidian-kit@0.178.0, src/apps/diachronic/core/koda-tools.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Koda-Werkzeuge (Spec § 12): Diachronic bietet dem Wirt (koda-agent) drei Werkzeuge nach dem Kit-Vertrag `tool-provider`.
// Koda schreibt nie in den Text: es liefert Text, das Plugin vergleicht (wie „Änderungen markieren“) und setzt Vorschläge und Kommentare mit dem Autor „Koda“,
// nach einer Bestätigung und mit Stand davor. Rein: alles Obsidian-Abhängige kommt über {@link KodaHost}. Fehler sind Werte, nie Ausnahmen.
import { quietMarkdown } from "../../../kit/quiet-code";
import type { ProviderResult, ToolLang, ToolProviderApi } from "../../../kit/tool-provider";
import { createToolRunner, type ConfirmedWrite } from "../../../kit/tool-runner";
import type { ObjectSchema } from "../../../kit/validate-input";
import { neutralizeModelMarkdown } from "../../../kit/safe-markdown";
import { notePathArg } from "../../../kit/note-path-arg";
import { hasFetchFragment } from "../../../kit/fetch-fragment";
import { visibleLine } from "../../../kit/visible-line";
import { readDocMeta } from "./doc-meta";
import { DIACHRONIC_TOOL_TEXTS } from "../strings";
import { parseCritic } from "../../../kit/critic-markup";
import { machineReadText } from "../../../kit/machine-read";
import { markRound, rejectedIn } from "./marking";
import { joinDoc, splitDoc, ZONE_MARKERS } from "./meta-zone";
import { diachronicReview } from "./review";
import type { DocMeta, ZoneEntry } from "./types";

/** Der Autor der Vorschläge und Kommentare aus Koda (Spec § 12). */
export const KODA_AUTHOR = "Koda";

export interface KodaHost {
  /** `false`, solange das Plugin nicht geladen ist: dann bietet es nichts an (`tools()` leer, Festlegung (h)). */
  ready(): boolean;
  now(): Date;
  newId(): string;
  readNote(path: string): Promise<{ ok: true; text: string } | { ok: false }>;
  /** Die Pfade (Dateien oder Muster), die ein Stand vor einer Koda-Runde berührt: Ordner der Stände und der Stand-Notizen. */
  standPaths(docId: string, path: string, text: string, meta: DocMeta): Promise<string[]>;
  saveStand(docId: string, path: string, text: string, meta: DocMeta): Promise<void>;
  /** Was ein Schreiben außer der Notiz und den Ständen berührt (Snapshot ohne Editor, Einstellungsdatei, Ordner der Ablage): Teil der Obergrenze `paths` (Vertrag (e)). */
  sidePaths(path: string): string[];
  /** Schreibt, was `edit` aus dem frischen Text macht (oder nichts, bei `{ ok: false }`). */
  writeNote(path: string, mode: "edit" | "review", edit: (text: string) => { ok: true; text: string } | { ok: false; reason: string }): Promise<{ ok: true } | { ok: false; reason: string; /** Der fertige Satz des Schreibwegs, wenn die Notiz beschäftigt ist oder sich nicht sichern lässt. */ message?: string }>;
}

type Key = keyof typeof DIACHRONIC_TOOL_TEXTS.en;

/** Eine unbekannte Sprache des Wirts fällt auf Englisch zurück (kein TypeError aus der Tabelle). */
const langOf = (lang: unknown): ToolLang => (lang === "de" ? "de" : "en");

function textsFor(lang: ToolLang): (key: Key, ...args: (string | number)[]) => string {
  const table = DIACHRONIC_TOOL_TEXTS[langOf(lang)];
  return (key, ...args) => table[key].replace(/\{(\d+)\}/g, (_m, i: string) => String(args[Number(i)] ?? ""));
}
type Say = ReturnType<typeof textsFor>;

const line = (text: string): string => visibleLine(text, 120, { ellipsis: true });
const bad = (field: string, message: string): ProviderResult => ({ ok: false, reason: "bad-args", field, message });
const failed = (message: string): ProviderResult => ({ ok: false, reason: "failed", message });

function schema(props: ObjectSchema["properties"], required: string[]): ObjectSchema {
  return { type: "object", properties: props, required };
}

type ToolName = "diachronic_propose_revision" | "diachronic_comment" | "diachronic_read_feedback";

/** Beschreibung und Schema eines Werkzeugs in der Sprache des Wirts. */
function define(name: ToolName, lang: ToolLang): { description: string; parameters: ObjectSchema } {
  const say = textsFor(lang);
  const str = (key: Key) => ({ type: "string" as const, description: say(key) });
  switch (name) {
    case "diachronic_propose_revision": return { description: say("tool.proposeRevision"), parameters: schema({ path: str("arg.path"), revised: str("arg.revised"), section: str("arg.section") }, ["path", "revised"]) };
    case "diachronic_comment": return { description: say("tool.comment"), parameters: schema({ path: str("arg.path"), quote: str("arg.quote"), text: str("arg.text") }, ["path", "quote", "text"]) };
    case "diachronic_read_feedback": return { description: say("tool.readFeedback"), parameters: schema({ path: str("arg.path") }, ["path"]) };
  }
}

interface Loaded { path: string; text: string; meta: DocMeta; parts: Extract<ReturnType<typeof splitDoc>, { ok: true }>["parts"] }

/** Pfad prüfen, Notiz lesen, Kennung und Block lesen. Der Fehlerwert ist die fertige Antwort. */
async function load(host: KodaHost, say: Say, args: Record<string, unknown>): Promise<Loaded | ProviderResult> {
  const path = notePathArg(args["path"]);
  if (path === null) return bad("path", say("err.path"));
  const read = await host.readNote(path);
  if (!read.ok) return failed(say("err.noNote", path));
  const meta = readDocMeta(read.text);
  if (!meta) return failed(say("err.notTracked", path));
  const split = splitDoc(read.text);
  if (!split.ok) return failed(say("err.block", path, split.reason));
  return { path, text: read.text, meta, parts: split.parts };
}
const isResult = (x: Loaded | ProviderResult): x is ProviderResult => "ok" in x;

function stateWord(say: Say, e: ZoneEntry): string {
  return e.state === "rejected" ? say("fb.rejected") : e.state === "accepted" ? say("fb.accepted") : say("fb.open");
}

async function readFeedback(host: KodaHost, say: Say, args: Record<string, unknown>): Promise<ProviderResult> {
  const l = await load(host, say, args);
  if (isResult(l)) return l;
  const { path, text, meta, parts } = l;
  // „Seit der letzten Koda-Runde“: ab dem jüngsten Vorschlag von Koda; ohne einen solchen alles.
  const own = parts.entries.filter((e) => e.kind !== "comment" && e.author === KODA_AUTHOR).map((e) => e.time).sort();
  const since = own.at(-1) ?? "";
  const suggestions = parts.entries.filter((e) => e.kind !== "comment" && e.time >= since);
  const model = diachronicReview.readReview(text);
  if ("error" in model) return failed(say("err.block", path, model.error));
  const threads = model.threads.map((th) => ({
    id: th.id,
    anchor: th.anchor?.text ?? "",
    resolved: th.resolved,
    comments: th.comments.map((c) => ({ author: c.entry?.author ?? "", time: c.entry?.time ?? "", text: c.mark.text })),
  }));
  const rows = suggestions.map((e) => `- [${e.id}] ${e.kind} by ${line(e.author)} (${stateWord(say, e)}): ${line(e.quote.exact)}`);
  const crows = threads.flatMap((th) => [
    `- [${th.id}]${th.resolved ? ` (${say("fb.resolved")})` : ""} "${line(th.anchor)}"`,
    ...th.comments.map((c) => `    ${line(c.text)}`),
  ]);
  const content = [
    say("fb.head", path, meta.round),
    say("fb.suggestions"), ...(rows.length > 0 ? rows : [say("fb.none")]),
    say("fb.comments"), ...(crows.length > 0 ? crows : [say("fb.none")]),
  ].join("\n");
  const data = {
    note: path, round: meta.round,
    suggestions: suggestions.map((e) => ({ id: e.id, kind: e.kind, author: e.author, time: e.time, round: e.round, state: e.state, text: e.quote.exact })),
    threads,
  };
  return { ok: true, content, data };
}


/** Alle Fundstellen von `needle` in `hay` (nicht überlappend gezählt wäre zu knapp: ein Zitat „aa“ in „aaa“ ist nicht eindeutig). */
function occurrences(hay: string, needle: string): number[] {
  const at: number[] = [];
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) at.push(i);
  return at;
}

/** Jeder Öffner und Schließer von CriticMarkup und die Grenzen des Plugin-Blocks: im Kommentartext nie zulässig (er stünde in einer Marke, und ein Schließer paarte sich mit einem Öffner der Notiz). */
const DELIMITERS = ["{++", "{--", "{~~", "{==", "{>>", "++}", "--}", "~~}", "==}", "<<}", "~>", ZONE_MARKERS.begin, ZONE_MARKERS.end] as const;
const hasDelimiter = (text: string): boolean => DELIMITERS.some((d) => text.includes(d));

/** Längste Kommentare, die Koda setzen darf. */
const MAX_COMMENT = 4000;
/** Steuerzeichen und Richtungszeichen (NUL, LRM/RLM, Einbettungen und Isolate), die in Texten des Modells nichts zu suchen haben: sie verdrehen die Anzeige. */
const isControl = (c: number): boolean => c === 0 || c === 0x200e || c === 0x200f || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069);
const hasControl = (...texts: (string | null | undefined)[]): boolean => texts.some((t) => typeof t === "string" && [...t].some((ch) => isControl(ch.codePointAt(0) ?? 1)));


/** Die Stücke, die der Vergleich NEU in die Notiz setzt (Einfügungen und die neue Seite von Ersetzungen), nicht der Text, der aus der Notiz stammt. Die Lesesicht zeigt einen Vorschlag `{++…++}` gerendert,
 *  ein Fernbild lüde also vor der Annahme (Grenze für Modelltext: `neutralizeModelMarkdown`; bei Marken ginge es nur durch Ändern des Textes, das die Zeichen-für-Zeichen-Prüfung bricht). */
const insertedPieces = (raws: readonly string[]): string[] => raws.flatMap((raw) => parseCritic(raw, { skipFrontmatter: false }).marks.flatMap((m) => (m.kind === "insertion" ? [m.text] : m.replacement !== undefined ? [m.replacement] : [])));

/** Die Zeilen mit aktivem Inhalt (Befehle und Abfragen für andere Plugins, siehe `quietMarkdown`), der nicht wörtlich schon in `keep` stand. Mit einem Backtick darin samt dem Text bis zum nächsten im Absatz: so weit reicht der Code. */
function activeLines(text: string, keep: string): string[] {
  const quiet = quietMarkdown(text, { keep });
  if (quiet === text) return [];
  const lines = quiet.split("\n");
  const own = text.split("\n");
  return own.flatMap((x, i) => (x === lines[i] ? [] : [x.includes("`") ? x + (/^(?:\n(?![ \t]*(?:\n|$))[^`\n]*)*`/.exec(`\n${own.slice(i + 1).join("\n")}`)?.[0] ?? "") : x]));
}

/** Ein Stück des Textes mit Marken: unveränderter Text (alle gleich) oder ein neuer Vorschlag. `raw` ist, was in der Notiz steht, solange er offen ist. */
interface Piece { raw: string; old: string; next: string }

/** Der Text mit den Marken, zerlegt an den neuen Vorschlägen. `added` sind sie der Reihe nach; ältere Marken bleiben unveränderter Text. */
function piecesOf(marked: string, added: readonly ZoneEntry[]): Piece[] {
  const out: Piece[] = [], same = (text: string): number => out.push({ raw: text, old: text, next: text });
  let from = 0, n = 0;
  for (const m of parseCritic(marked, { skipFrontmatter: false }).marks) {
    const entry = added[n];
    const raw = marked.slice(m.start, m.end);
    if (entry === undefined || entry.quote.exact !== raw || !marked.slice(0, m.start).endsWith(entry.quote.prefix ?? "")) continue;
    n++;
    same(marked.slice(from, m.start));
    out.push(m.kind === "insertion" ? { raw, old: "", next: m.text } : { raw, old: m.text, next: m.replacement ?? "" });
    from = m.end;
  }
  same(marked.slice(from));
  return out;
}

const OPEN = /(?:<|&[#\w]{1,12};?)%/g, CLOSE = /%(?:>|&[#\w]{1,12};?)/g;
const lastAt = (text: string, re: RegExp): number => { let at = -1; for (const m of text.matchAll(re)) at = m.index; return at; };

/** Jeder Befehl im Text samt Klammern, von jeder öffnenden bis zur nächsten schließenden. */
function commandsOf(text: string): string[] {
  const ends = [...text.matchAll(CLOSE)].map((m) => m.index + m[0].length);
  let e = 0;
  return [...text.matchAll(OPEN)].flatMap((m) => {
    while (e < ends.length && (ends[e] ?? 0) < m.index + m[0].length + 2) e++;
    const end = ends[e];
    return end === undefined ? [] : [text.slice(m.index, end)];
  });
}

/** Unveränderter Text, geteilt nach Leerzeilen und vor jedem Listenpunkt und jeder Überschrift: Code in Backticks geht darüber nie hinaus. */
function cutText(text: string): string[] {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [""], out: string[] = [];
  let cur = "";
  lines.forEach((line, i) => {
    // Das Stück kann mitten in einer Zeile beginnen: Die erste zählt nicht als ganze.
    if ((i > 1 && lines[i - 1]?.trim() === "" && line.trim() !== "") || (i > 0 && /^ {0,3}(?:[-*+]|#{1,6})[ \t]+\S/.test(line))) { out.push(cur); cur = ""; }
    cur += line;
  });
  return [...out, cur];
}

/** Die Stücke in Abschnitten, getrennt nur, wo kein Vorschlag steht. Ein Befehl darf über Leerzeilen gehen, deshalb endet ein Abschnitt nicht zwischen seinen Klammern. */
function sectionsOf(pieces: readonly Piece[]): Piece[][] {
  const out: Piece[][] = [];
  let cur: Piece[] = [], old = "", next = "";
  const add = (p: Piece): void => { cur.push(p); old += p.old; next += p.next; };
  for (const p of pieces) {
    if (p.old !== p.next) { add(p); continue; }
    cutText(p.old).forEach((part, i) => {
      if (i > 0 && ![old, next].some((x) => lastAt(x, OPEN) > lastAt(x, CLOSE))) {
        out.push(cur);
        cur = []; old = ""; next = "";
      }
      add({ raw: part, old: part, next: part });
    });
  }
  out.push(cur);
  return out;
}

/** Zeichen, aus denen ein Befehl oder eine Abfrage entsteht, und solche, die verschieben, welche Backticks zusammengehören. */
const SIGN = /[%`=$<>&;\\\n*_~[\]()!]/;
/** Ein Befehl samt Klammern, oder ein Backtick vor `=` bis zum nächsten Backtick. */
const REGION = /(?:<|&[#\w]{1,12};?)%[^]*?%(?:>|&[#\w]{1,12};?)|`[\s\0]*\$?\0*=[^`]*`/g;

/** Die Vorschläge eines Abschnitts, die aktiven Inhalt schaffen oder ändern können: mit einem der Zeichen darin oder daneben, oder mitten in einem Befehl oder einer Abfrage. */
function touchyIn(section: readonly Piece[]): number[] {
  const spans = (["old", "next"] as const).map((side) => ({ side, at: 0, list: [...section.map((p) => p[side]).join("").matchAll(REGION)].map((m) => ({ from: m.index, to: m.index + m[0].length })) }));
  return section.flatMap((p, i) => {
    const inside = spans.some((x) => x.list.some((r) => r.from <= x.at + p[x.side].length && x.at <= r.to));
    for (const x of spans) x.at += p[x.side].length;
    if (p.old === p.next) return [];
    // Leerraum daneben zählt nicht; steht dort nur welcher, gilt der Vorschlag als betroffen.
    const left = (section[i - 1]?.raw ?? "").trimEnd().slice(-1), right = (section[i + 1]?.raw ?? "").trimStart().slice(0, 1);
    return inside || left === "" || right === "" || SIGN.test(left + p.old + p.next + right) ? [i] : [];
  });
}

/** Bis zu so vielen betroffenen Vorschlägen im Abschnitt zählt jede Folge, darüber nur kurze (Laufzeit). */
const ALL_RUNS = 12, SHORT_RUN = 3;

/** Die Fassungen eines Abschnitts, wenn erst ein Teil der Vorschläge entschieden ist: jede Folge benachbarter angenommen oder abgelehnt, die übrigen andersherum oder noch offen.
 *  Das genügt: Anfang und Ende eines Befehls hängen je an einem Vorschlag, dazwischen zählt nur, ob sich etwas ändert. */
function* partly(section: readonly Piece[]): Generator<string> {
  const slots = touchyIn(section);
  const reach = slots.length > ALL_RUNS ? SHORT_RUN : slots.length;
  for (let a = 0; a < slots.length; a++) {
    for (let b = a; b < Math.min(slots.length, a + reach); b++) {
      const from = slots[a] ?? 0, to = slots[b] ?? 0;
      const mix = (inside: keyof Piece, outside: keyof Piece): string => section.map((p, i) => p[i >= from && i <= to ? inside : outside]).join("");
      yield mix("next", "old");
      yield mix("old", "next");
      yield mix("next", "raw");
      yield mix("old", "raw");
    }
  }
}

/** Prüft gegen `before`, ob ein Text aktiven Inhalt enthält, der dort nicht Zeichen für Zeichen schon stand.
 *  `near` ist der Teil von `before`, zu dem der Text gehört: reicht er als Vergleich, wird die ganze Notiz nicht noch einmal gelesen (Laufzeit). */
function freshAgainst(before: string): (text: string, near?: string) => boolean {
  // Was eine vorsichtige Lesart schon in der alten Fassung nennt, hält nichts auf. Ein Befehl kann über mehrere Zeilen gehen: seine erste ist dann bekannt, obwohl sich eine andere geändert hat.
  const known = new Set(activeLines(before, before)), own = new Set(commandsOf(before));
  const lines = (text: string, keep: string): boolean => activeLines(text, keep).some((x) => !known.has(x));
  return (text, near = before) => (lines(text, near) && (near === before || lines(text, before))) || commandsOf(text).some((x) => !own.has(x));
}

/** Ob die Fassung aktiven Inhalt in die Notiz bringt. Eigene Befehle und Abfragen der Notiz bleiben erlaubt, solange sie Zeichen für Zeichen dieselben sind oder ganz wegfallen.
 *  Die Vorschläge stehen zuerst offen in der Notiz und werden einzeln entschieden. Deshalb zählen neben der ganzen Fassung auch der Text mit den Marken und die Zwischenstände. */
function addsActive(before: string, after: string, marked: string, added: readonly ZoneEntry[]): boolean {
  const fresh = freshAgainst(before);
  if (fresh(after) || fresh(marked)) return true;
  for (const section of sectionsOf(piecesOf(marked, added))) {
    if (!section.some((p) => /[%`=]|&#/.test(p.old + p.next))) continue;
    const near = section.map((p) => p.old).join("");
    for (const text of partly(section)) if (fresh(text, near)) return true;
  }
  return false;
}

/** Zitat und Text bleiben, wie das Modell sie schickt (nur die Enden werden gekappt); der Kommentar steht einzeilig im Text der Marke. */
async function prepareComment(host: KodaHost, say: Say, args: Record<string, unknown>): Promise<ProviderResult | ConfirmedWrite> {
  // Das Schema hat `quote` und `text` als nicht leere Texte geprüft, `checkComment` den Inhalt.
  const quote = args["quote"] as string;
  const body = args["text"] as string;
  const l = await load(host, say, args);
  if (isResult(l)) return l;
  const { path, meta } = l;
  // Der Kommentar wird in der Lesesicht gerendert: Bilder, Einbettungen, HTML, Code-Zäune, Befehle und Abfragen werden zu Text (Grenze für Modelltext).
  const safe = neutralizeModelMarkdown(body).trim();
  const place = (text: string): { ok: true; start: number; end: number } | { ok: false; message: string } => {
    const model = diachronicReview.readReview(text);
    if ("error" in model) return { ok: false, message: say("err.block", path, model.error) };
    // Gesucht wird nur im Text der Notiz, nicht im Block dahinter.
    const split = splitDoc(text);
    if (!split.ok) return { ok: false, message: say("err.block", path, split.reason) };
    const hits = occurrences(split.parts.body, quote);
    if (hits.length === 0) return { ok: false, message: say("err.quoteNone", path) };
    if (hits.length > 1) return { ok: false, message: say("err.quoteMany", path, hits.length) };
    const at = model.bodyStart + (hits[0] ?? 0);
    return { ok: true, start: at, end: at + quote.length };
  };
  const seen = place(l.text);
  if (!seen.ok) return bad("quote", seen.message);
  return {
    preview: { summary: say("prev.comment", path, line(quote), line(safe)), paths: [path, ...host.sidePaths(path)] },
    run: () => writeComment(host, say, { path, meta, quote, safe, place }),
  };
}

async function writeComment(host: KodaHost, say: Say, c: { path: string; meta: DocMeta; quote: string; safe: string; place: (text: string) => { ok: true; start: number; end: number } | { ok: false; message: string } }): Promise<ProviderResult> {
  const { path, meta, quote, safe, place } = c;
  let refusal = "";
  const out = await host.writeNote(path, "review", (text) => {
    // Zwischen Vorschau und Schreiben kann sich die Notiz geändert haben: neu suchen, und nur schreiben, wenn das Zitat noch genau einmal dasteht.
    const at = place(text);
    if (!at.ok) { refusal = at.message; return { ok: false, reason: "stale" }; }
    const r = diachronicReview.addComment(text, { start: at.start, end: at.end }, {
      author: KODA_AUTHOR, time: host.now().toISOString(), round: meta.round, body: safe, newId: () => host.newId(), expect: quote,
    });
    if (!r.ok) { refusal = say("err.commentRefused", r.reason); return { ok: false, reason: r.reason }; }
    // Der Vertrag der Notiz bleibt heil: der Block lässt sich lesen, und es kam nichts als der eine Kommentar (und seine Hervorhebung) dazu.
    const was = splitDoc(text), is = splitDoc(r.text);
    if (!was.ok || !is.ok || !onlyAdded(text, r.text)) { refusal = say("err.commentRefused", "markup"); return { ok: false, reason: "stale" }; }
    // Steht das Zitat in einem eigenen Befehl der Notiz, würde der Kommentar Teil davon.
    if (freshAgainst(was.parts.body)(is.parts.body)) { refusal = say("err.command"); return { ok: false, reason: "stale" }; }
    return r;
  });
  if (!out.ok) return failed(refusal !== "" ? refusal : out.message ?? say("err.write", path, out.reason));
  return { ok: true, content: say("msg.commented", path), data: { note: path } };
}

/** Zusatzprüfung der Argumente von `diachronic_comment` (nach dem Schema, vor jeder Rückfrage). */
function checkComment(args: Record<string, unknown>, lang: ToolLang): { field: string; message: string } | null {
  const say = textsFor(lang);
  const body = args["text"] as string;
  if (hasDelimiter(body)) return { field: "text", message: say("err.commentMarkup") };
  if (body.length > MAX_COMMENT) return { field: "text", message: say("err.commentLong", MAX_COMMENT) };
  if (hasControl(body, args["quote"] as string)) return { field: "text", message: say("err.control") };
  // Ein Kommentar braucht keine Bilder und Adressen: lieber ablehnen als neutralisieren.
  if (hasFetchFragment(body)) return { field: "text", message: say("err.remote") };
  return null;
}

/** Die Marken eines Textes im Wortlaut, sortiert: so lassen sich zwei Texte auf „dieselben Marken“ vergleichen. */
const rawMarks = (text: string): string[] => parseCritic(text, { skipFrontmatter: false }).marks.map((m) => text.slice(m.start, m.end)).sort();

const unclosedKinds = (text: string): string => parseCritic(text, { skipFrontmatter: false }).unclosed.map((u) => u.kind).sort().join(",");

/** Nach dem Schreiben eines Kommentars: die alten Marken stehen unverändert da, dazu höchstens zwei neue (Hervorhebung und Kommentar), und es gibt keinen neuen offenen Öffner. */
function onlyAdded(beforeNote: string, afterNote: string): boolean {
  // Nur der Text der Notiz: der Block dahinter trägt die Zitate der Marken als JSON.
  const b = splitDoc(beforeNote);
  const a = splitDoc(afterNote);
  if (!b.ok || !a.ok) return false;
  const before = b.parts.body;
  const after = a.parts.body;
  const old = rawMarks(before);
  const now = rawMarks(after);
  const rest = [...now];
  for (const m of old) {
    const i = rest.indexOf(m);
    if (i < 0) return false;
    rest.splice(i, 1);
  }
  return rest.length <= 2 && rest.every((m) => m.startsWith("{==") || m.startsWith("{>>")) && unclosedKinds(before) === unclosedKinds(after);
}

/** Festlegung (Spec § 7, hier gebaut als Vergleich statt Platzhalter): die bestehenden Marken und Kommentare müssen im überarbeiteten Text Zeichen für Zeichen wiederkehren, und es darf keine fremde Marke hinzukommen.
 *  Das deckt zwei Fälle mit einem Maß: fehlt oder ändert sich eine Marke, ist „die Runde abgelehnt“; schreibt das Modell eigenes CriticMarkup, wird es nicht als Marke ausgeführt, sondern abgelehnt. */
function sameMarks(base: string, revised: string): boolean {
  const a = rawMarks(base);
  const b = rawMarks(revised);
  // Ein Öffner ohne Schließer ist keine Marke, würde aber nach dem Schreiben mit etwas Späterem zusammenfinden: auch er muss gleich bleiben.
  return a.length === b.length && a.every((x, i) => x === b[i]) && unclosedKinds(base) === unclosedKinds(revised);
}

/** Die Absätze (durch Leerzeilen getrennt, ohne abschließende Umbrüche). */
function paragraphs(body: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let from = 0;
  for (const sep of body.matchAll(/(?:\r?\n[ \t]*){2,}|(?:\r?\n)+$/g)) {
    if (sep.index > from) out.push([from, sep.index]);
    from = sep.index + sep[0].length;
  }
  if (from < body.length) out.push([from, body.length]);
  return out;
}

/** Kodas Fassung des gezeigten Textes auf den Rohtext legen, ohne zu raten: Absätze mit offenem Vorschlag bleiben Zeichen für Zeichen stehen und müssen in Kodas Fassung unverändert und als eigene Absätze vorkommen; `null`, wenn nicht. */
function keepOpenParagraphs(body: string, revised: string): string | null {
  const changes = parseCritic(body, { skipFrontmatter: false }).marks.filter((m) => m.kind !== "comment" && m.kind !== "highlight");
  const all = paragraphs(body);
  const span = (i: number): [number, number] => all[i] ?? [0, 0];
  const held = new Set<number>();
  all.forEach(([a, b], i) => { if (changes.some((m) => m.start < b && m.end > a)) held.add(i); });
  // Eine Marke über eine Leerzeile hält alle berührten Absätze; ein Absatz, der gezeigt leer ist, braucht einen Nachbarn als Anker.
  const regions: Array<[number, number]> = [];
  for (const i of [...held].sort((x, y) => x - y)) {
    const last = regions[regions.length - 1];
    if (last && (i <= last[1] + 1 || changes.some((m) => m.start < span(last[1])[1] && m.end > span(i)[0]))) last[1] = i;
    else regions.push([i, i]);
  }
  for (const r of regions) {
    while (machineReadText(body.slice(span(r[0])[0], span(r[1])[1])).trim() === "") {
      if (r[0] > 0) r[0]--; else if (r[1] < all.length - 1) r[1]++; else return null;
    }
  }
  const view = machineReadText(body);
  const blankBefore = /(?:^|\n[ \t]*\r?\n)[ \t]*$/;
  const blankAfter = /^[ \t]*(?:$|\r?\n[ \t]*(?:\r?\n|$))/;
  let out = "";
  let cursor = 0;
  for (const [first, last] of regions) {
    const raw = body.slice(span(first)[0], span(last)[1]);
    const shown = machineReadText(raw);
    const at = revised.indexOf(shown, cursor);
    if (at < 0 || occurrences(revised, shown).length !== 1 || occurrences(view, shown).length !== 1) return null;
    if (!blankBefore.test(revised.slice(0, at)) || !blankAfter.test(revised.slice(at + shown.length))) return null;
    out += revised.slice(cursor, at) + raw;
    cursor = at + shown.length;
  }
  return out + revised.slice(cursor);
}

/** Die Paare aus Marke und direkt folgendem Kommentar: der Kommentar gehört zu ihr. */
function commentPairs(text: string): string[] {
  const marks = parseCritic(text, { skipFrontmatter: false }).marks;
  return marks.flatMap((m, i) => {
    const prev = marks[i - 1];
    return m.kind === "comment" && prev && prev.end === m.start ? [text.slice(prev.start, m.end)] : [];
  });
}

/** Ob jedes solche Paar danach noch mindestens so oft vorkommt. */
function commentsStay(before: string, after: string): boolean {
  const left = commentPairs(after);
  return commentPairs(before).every((pair) => {
    const at = left.indexOf(pair);
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  });
}

type Proposal =
  | { ok: true; text: string; entries: number; first: string[]; nothing: false; skipped: string[] }
  | { ok: true; nothing: true; skipped: string[] }
  | { ok: false; result: ProviderResult };

/** Vorschläge aus dem überarbeiteten Text für genau diesen Stand der Notiz. Rein, schreibt nichts. */
function propose(host: KodaHost, say: Say, path: string, text: string, meta: DocMeta, revisedIn: string, sectionIn: string | null): Proposal {
  let revised = revisedIn;
  let section = sectionIn;
  const split = splitDoc(text);
  if (!split.ok) return { ok: false, result: failed(say("err.block", path, split.reason)) };
  const { parts } = split;
  // Die Zeilenenden der Notiz gelten auch für den Text des Modells: sonst wäre jede Zeile eine Änderung.
  const eol = parts.body.includes("\r\n") ? "\r\n" : "\n";
  const lines = (x: string): string => x.replace(/\r\n|\n/g, eol);
  revised = lines(revised);
  if (section !== null) section = lines(section);
  // `read_note` zeigt offene Vorschläge nicht (`machineReadText`): liegt Kodas Fassung auf diesem Text, wird sie unten mit den Marken zusammengeführt.
  const view = machineReadText(parts.body);
  let source = parts.body;
  let body = revised;
  if (section !== null) {
    let hits = occurrences(source, section);
    // Liegen offene Vorschläge in der Notiz, bezieht sich `section` auf den gezeigten Text (auch eine Stelle, die der Rohtext wörtlich trägt).
    if (view !== parts.body && occurrences(view, section).length > 0) { source = view; hits = occurrences(view, section); }
    if (hits.length === 0) return { ok: false, result: bad("section", say("err.sectionNone", path)) };
    if (hits.length > 1) return { ok: false, result: bad("section", say("err.sectionMany", path, hits.length)) };
    const at = hits[0] ?? 0;
    body = source.slice(0, at) + revised + source.slice(at + section.length);
  }
  if (view !== parts.body && sameMarks(view, body) && !sameMarks(parts.body, body)) {
    const kept = keepOpenParagraphs(parts.body, body);
    if (kept === null) return { ok: false, result: bad("revised", say("err.overlap")) };
    body = kept;
  }
  if (body.includes(ZONE_MARKERS.begin) || body.includes(ZONE_MARKERS.end) || (/^---\r?\n/.test(body) && !/^---\r?\n/.test(parts.body))) return { ok: false, result: bad("revised", say("err.zone")) };
  if (!sameMarks(parts.body, body)) return { ok: false, result: bad("revised", say("err.markup")) };
  if (!commentsStay(parts.body, body)) return { ok: false, result: bad("revised", say("err.markup")) };
  const r = markRound({ text: joinDoc({ ...parts, body }), baseBody: parts.body, author: KODA_AUTHOR, time: host.now().toISOString(), round: meta.round, newId: () => host.newId(), rejected: rejectedIn(parts.entries, meta.round) });
  if (!r.ok) return r.reason === "nothing-changed" ? { ok: true, nothing: true, skipped: r.skipped ?? [] } : { ok: false, result: failed(say("err.refused", r.reason)) };
  if (insertedPieces(r.added.map((e) => e.quote.exact)).some(hasFetchFragment)) return { ok: false, result: bad("revised", say("err.remote")) };
  const marked = splitDoc(r.text);
  if (!marked.ok || addsActive(parts.body, body, marked.parts.body, r.added)) return { ok: false, result: bad("revised", say("err.command")) };
  return { ok: true, nothing: false, skipped: r.skipped, text: r.text, entries: r.added.length, first: r.added.slice(0, 3).map((e) => line(e.quote.exact)) };
}

/** Nichts zu setzen: unverändert, oder alles davon hat die Person in dieser Runde schon abgelehnt. */
function nothingResult(say: Say, path: string, suppressed: number): ProviderResult {
  return { ok: true, content: suppressed > 0 ? say("msg.alreadyRejected", suppressed) : say("msg.nothingChanged"), data: { note: path, suggestions: 0, alreadyRejected: suppressed } };
}

async function prepareProposal(host: KodaHost, say: Say, args: Record<string, unknown>): Promise<ProviderResult | ConfirmedWrite> {
  // Schema: `revised` ist ein nicht leerer Text, `section` fehlt oder ist ein Text; `checkProposal` prüft die Zeichen.
  const revised = args["revised"] as string;
  const sectionRaw = args["section"];
  const section = typeof sectionRaw === "string" && sectionRaw !== "" ? sectionRaw : null;
  const l = await load(host, say, args);
  if (isResult(l)) return l;
  const { path, meta } = l;
  const seen = propose(host, say, path, l.text, meta, revised, section);
  if (!seen.ok) return seen.result;
  if (seen.nothing) return nothingResult(say, path, seen.skipped.length);
  const paths = [path, ...(await host.standPaths(meta.id, path, l.text, meta)), ...host.sidePaths(path)];
  const summary = [say("prev.proposal", path, seen.entries), ...seen.first.map((f) => say("prev.first", f)), ...(seen.skipped.length > 0 ? [say("msg.alreadyRejected", seen.skipped.length), ...seen.skipped.slice(0, 3).map((x) => say("prev.first", line(x)))] : [])].join("\n");
  return { preview: { summary, paths }, run: () => writeProposal(host, say, { path, meta, original: l.text, revised, section }) };
}

async function writeProposal(host: KodaHost, say: Say, c: { path: string; meta: DocMeta; original: string; revised: string; section: string | null }): Promise<ProviderResult> {
  const { path, meta, original, revised, section } = c;
  // Zuerst der Stand, dann der Text (wie bei „Alle annehmen“): scheitert das Schreiben, liegt der Text im Stand.
  // Erst prüfen, dann den Stand: ein Stand „vor Koda-Runde“ entsteht nur für eine Runde, die jetzt noch geschrieben werden kann.
  const current = await host.readNote(path);
  if (!current.ok || current.text !== original) return failed(say("err.stale", path));
  const again = propose(host, say, path, current.text, meta, revised, section);
  if (!again.ok) return again.result;
  if (again.nothing) return nothingResult(say, path, again.skipped.length);
  await host.saveStand(meta.id, path, original, meta);
  let refusal = "";
  let written = 0;
  let suppressed = 0;
  const out = await host.writeNote(path, "edit", (text) => {
    // Nur schreiben, was die Vorschau zeigte: derselbe Text, dieselbe Zahl.
    if (text !== original) { refusal = say("err.stale", path); return { ok: false, reason: "stale" }; }
    const last = propose(host, say, path, text, meta, revised, section);
    if (!last.ok || last.nothing) { refusal = last.ok ? say("msg.nothingChanged") : (last.result as { message: string }).message; return { ok: false, reason: "stale" }; }
    written = last.entries;
    suppressed = last.skipped.length;
    return { ok: true, text: last.text };
  });
  if (!out.ok) return failed(refusal !== "" ? refusal : out.message ?? say("err.write", path, out.reason));
  const content = [say("msg.proposed", path, written), ...(suppressed > 0 ? [say("msg.alreadyRejected", suppressed)] : [])].join(" ");
  return { ok: true, content, data: { note: path, suggestions: written, alreadyRejected: suppressed } };
}

/** Zusatzprüfung der Argumente von `diachronic_propose_revision`. */
function checkProposal(args: Record<string, unknown>, lang: ToolLang): { field: string; message: string } | null {
  const section = args["section"];
  return hasControl(args["revised"] as string, typeof section === "string" ? section : null) ? { field: "revised", message: textsFor(lang)("err.control") } : null;
}

/** Das Kit-Gerüst `createToolRunner` trägt Schema-Prüfung, Bestätigung (nur ein echtes `true`), Ausnahmen und die Reihenfolge; hier stehen nur die drei Werkzeuge. */
export function createKodaToolProvider(host: KodaHost): ToolProviderApi {
  const base = (name: ToolName) => ({ name, define: (lang: ToolLang) => define(name, langOf(lang)) });
  return createToolRunner({
    offered: () => host.ready(),
    unavailable: () => (host.ready() ? null : { ok: false, reason: "unavailable", detail: "not-loaded", message: "Diachronic is not loaded" }),
    tools: [
      { ...base("diachronic_propose_revision"), writes: true, check: (args, lang) => checkProposal(args, lang), prepare: (args, lang) => prepareProposal(host, textsFor(lang), args) },
      { ...base("diachronic_comment"), writes: true, check: (args, lang) => checkComment(args, lang), prepare: (args, lang) => prepareComment(host, textsFor(lang), args) },
      { ...base("diachronic_read_feedback"), writes: false, run: (args, lang) => readFeedback(host, textsFor(lang), args) },
    ],
  });
}
