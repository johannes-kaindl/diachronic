// vendored from obsidian-kit@0.171.0, src/obsidian/critic-reading.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * CriticMarkup in der Leseansicht: ein Markdown-Postprozessor zeichnet `{++neu++}`, `{--alt--}`, `{~~alt~>neu~~}`, `{==Abschnitt==}` und
 * `{>>Kommentar<<}` als `<ins>`, `<del>`, `<mark>` und Kommentar in eckigen Klammern, statt der rohen Zeichen. Gegenstück zu `critic-editor`
 * (dieselbe Grammatik `parseCritic`, dieselben Klassen, dieselbe CSS-Konstante `CRITIC_EDITOR_CSS`); gebaut für Diachronic.
 *
 * - **Gelesen wird das gerenderte DOM, nicht der Quelltext.** Obsidian hat einen Teil der Marken da schon umgewandelt: aus `{~~alt~>neu~~}` wird
 *   `{<del>alt~&gt;neu</del>}`, aus `{==x==}` wird `{<mark>x</mark>}`. Der Baustein liest `<del>` und `<mark>` deshalb wieder als `~~` und `==` und löst
 *   sie auf, wenn ihre beiden Seiten die Begrenzer einer Marke sind. Trifft nur eine Seite, bleibt die Stelle, wie sie ist.
 * - **Je Textblock.** Eine Marke, die über einen Absatz, einen Listenpunkt oder eine Tabellenzelle hinausreicht, bleibt roh stehen: Obsidian rendert
 *   abschnittsweise, der Rest der Marke liegt oft in einem Abschnitt, den dieser Aufruf nicht sieht.
 * - **Nie in Code und Formeln.** `code`, Formeln und Einbettungen liest der Baustein als ein Zeichen. Stehen sie in einer Marke, bekommen sie als Ganzes
 *   deren Auszeichnung; sonst sähe ein eingefügtes Bild aus wie eines, das schon immer da stand.
 * - **Nichts verschwindet.** Eine Marke ohne Inhalt (`{++++}`) bleibt roh: ohne ihre Begrenzer wäre sie unsichtbar und doch noch offen. Ein Kommentar
 *   steht in eckigen Klammern, damit er auch ohne Farbe, im Ausdruck und im Export kein Satz des Textes ist.
 * - **Nur Anzeige.** Es entstehen Elemente und Textknoten, kein HTML aus Text; die Notiz ändert sich nie. Die Farbe je Autor des Editors gibt es hier nicht.
 */
import { parseCritic, type CriticMark } from "../kit/critic-markup";

/** Eine Seite eines `<del>` oder `<mark>`, gelesen als `~~` oder `==`. */
interface Side { start: number; end: number; el: HTMLElement; partner: Side | null }
interface Piece { start: number; end: number; node: Text | HTMLElement }
interface Run { text: string; pieces: Piece[]; sides: Side[] }
type Look = "ins" | "del" | "mark" | "comment";
/** Was mit einem Abschnitt des Textes geschieht: weg, durch Text ersetzt oder ausgezeichnet. */
interface Cut { start: number; end: number; look: Look | null; insert?: string }

const BLOCK = new Set(("ADDRESS ARTICLE ASIDE BLOCKQUOTE DETAILS DIALOG DD DIV DL DT FIELDSET FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE "
  + "SECTION SUMMARY TABLE TBODY THEAD TFOOT TR TD TH UL").split(" "));
/** Gelesen als ein Zeichen, nie von innen angefasst. */
const OPAQUE = "code, pre, script, style, textarea, input, button, select, svg, math, .math, img, video, audio, iframe, canvas, .internal-embed, [contenteditable='true'], .metadata-container";
const OBJECT = "\uFFFC";

/** Die Textblöcke unter `root`, jeder als ein Text mit den Knoten dahinter. */
function readRuns(root: HTMLElement): Run[] {
  const runs: Run[] = [];
  let parts: string[] = [];
  let at = 0;
  let pieces: Piece[] = [];
  let sides: Side[] = [];
  const add = (text: string): { start: number; end: number } => { const start = at; parts.push(text); at += text.length; return { start, end: at }; };
  const flush = (): void => {
    if (at > 0) runs.push({ text: parts.join(""), pieces, sides });
    parts = []; at = 0; pieces = []; sides = [];
  };
  const walk = (parent: HTMLElement): void => {
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === 3) { pieces.push({ ...add((node as Text).data), node: node as Text }); continue; }
      if (node.nodeType !== 1) continue;
      const el = node as HTMLElement;
      const block = BLOCK.has(el.tagName);
      if (el.matches(OPAQUE)) {
        if (block) flush(); else pieces.push({ ...add(OBJECT), node: el });
      } else if (block) {
        flush(); walk(el); flush();
      } else if (el.tagName === "BR") {
        add("\n");
      } else if (el.tagName === "DEL" || el.tagName === "MARK") {
        const text = el.tagName === "DEL" ? "~~" : "==";
        const open: Side = { ...add(text), el, partner: null };
        sides.push(open);
        walk(el);
        const close: Side = { ...add(text), el, partner: open };
        open.partner = close;
        sides.push(close);
      } else {
        walk(el);
      }
    }
  };
  walk(root);
  flush();
  return runs;
}

/** Die Schnitte einer Marke; `null`: sie bleibt roh. */
function cutsOf(m: CriticMark): Cut[] | null {
  if (m.contentStart === m.contentEnd) return null;
  const open: Cut = { start: m.start, end: m.contentStart, look: null };
  const close: Cut = { start: m.contentEnd, end: m.end, look: null };
  switch (m.kind) {
    case "insertion": return [open, { start: m.contentStart, end: m.contentEnd, look: "ins" }, close];
    case "deletion": return [open, { start: m.contentStart, end: m.contentEnd, look: "del" }, close];
    case "highlight": return [open, { start: m.contentStart, end: m.contentEnd, look: "mark" }, close];
    case "comment": return [{ ...open, insert: "[" }, { start: m.contentStart, end: m.contentEnd, look: "comment" }, { ...close, insert: "]" }];
    case "substitution": {
      if (m.text === "" && (m.replacement ?? "") === "") return null;
      const cut = m.contentStart + m.text.length;
      return [open, { start: m.contentStart, end: cut, look: "del" }, { start: cut, end: cut + 2, look: null }, { start: cut + 2, end: m.contentEnd, look: "ins" }, close];
    }
  }
}

/** Passen die `<del>` und `<mark>` innerhalb der Marke zu ihren Begrenzern? Liefert die aufzulösenden Elemente, `null`: die Marke bleibt roh. */
function delimiterElements(m: CriticMark, cuts: readonly Cut[], sides: readonly Side[]): HTMLElement[] | null {
  const els: HTMLElement[] = [];
  for (const s of sides) {
    const cut = cuts.find((c) => s.start < c.end && c.start < s.end);
    if (!cut) continue;
    if (s.start < cut.start || s.end > cut.end) return null;
    if (cut.look !== null) continue;
    const other = s.partner;
    const opens = cut.start === m.start;
    if (!opens && cut.end !== m.end) return null;
    if (!other || (opens ? other.start < m.contentEnd || other.end > m.end : other.start < m.start || other.end > m.contentStart)) return null;
    if (opens) els.push(s.el);
  }
  return els;
}

function styled(look: Look, text?: string): HTMLElement {
  if (look === "comment") return createSpan({ cls: "okit-critic-comment", text, attr: { role: "note" } });
  return createEl(look, { cls: look === "mark" ? "okit-critic-hl" : `okit-critic-${look}`, text });
}

/** Zeichnet die Marken unter `root`. Gibt ihre Zahl zurück. */
export function applyCriticReading(root: HTMLElement): number {
  if (!(root.textContent ?? "").includes("{")) return 0;
  let count = 0;
  for (const run of readRuns(root)) {
    if (!run.text.includes("{")) continue;
    const cuts: Cut[] = [];
    const unwrap: HTMLElement[] = [];
    let side = 0;
    // Code ist schon ein Zeichen: ein Backtick im Text ist hier ein gewöhnliches Zeichen.
    for (const m of parseCritic(run.text, { skipCode: false, skipFrontmatter: false }).marks) {
      const own: Side[] = [];
      while ((run.sides[side]?.end ?? Infinity) <= m.start) side++;
      for (let s = run.sides[side]; s !== undefined && s.start < m.end; s = run.sides[++side]) own.push(s);
      const c = cutsOf(m);
      const els = c && delimiterElements(m, c, own);
      if (!c || !els) continue;
      for (const x of c) cuts.push(x);
      for (const el of els) unwrap.push(el);
      count++;
    }
    draw(run, cuts);
    for (const el of unwrap) {
      while (el.firstChild) el.before(el.firstChild);
      el.remove();
    }
  }
  return count;
}

function draw(run: Run, cuts: readonly Cut[]): void {
  let ci = 0;
  for (const p of run.pieces) {
    while ((cuts[ci]?.end ?? Infinity) <= p.start) ci++;
    const first = cuts[ci];
    if (!first || first.start >= p.end) continue;
    if (p.node.nodeType === 1) {
      if (first.look === null) continue;
      const box = styled(first.look);
      p.node.replaceWith(box);
      box.appendChild(p.node);
      continue;
    }
    const node = p.node;
    const doc = node.ownerDocument;
    // Einzeln davor gesetzt statt `replaceWith(...liste)`: ein Absatz mit zehntausenden Marken sprengte sonst den Aufruf.
    const put = (x: Node): void => { node.before(x); };
    let at = p.start;
    for (let i = ci, c = cuts[i]; c !== undefined && c.start < p.end; c = cuts[++i]) {
      const start = Math.max(c.start, p.start);
      const end = Math.min(c.end, p.end);
      if (start > at) put(doc.createTextNode(run.text.slice(at, start)));
      // Ein Begrenzer kann über mehrere Knoten liegen: der Ersatz steht einmal, an seinem Anfang.
      if (c.look !== null) put(styled(c.look, run.text.slice(start, end)));
      else if (c.insert !== undefined && c.start >= p.start) put(doc.createTextNode(c.insert));
      at = end;
    }
    if (at < p.end) put(doc.createTextNode(run.text.slice(at, p.end)));
    node.remove();
  }
}

/** Der Postprozessor für `plugin.registerMarkdownPostProcessor(...)`. */
export function criticReadingPostProcessor(): (el: HTMLElement) => void {
  return (el) => { applyCriticReading(el); };
}
