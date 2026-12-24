// vendored from obsidian-kit@0.164.4, src/apps/diachronic/core/page-model.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Prüffassung (Variante C): die Notiz ohne Frontmatter und Metadaten-Block, Zeile für Zeile, mit den Marken als Stücken und den Kommentarfäden als Randnotizen.
import type { CriticMark } from "../../../kit/critic-markup";
import type { ReviewStoreError } from "../../../kit/critic-review";
import { splitDoc } from "./meta-zone";
import { diachronicReview } from "./review";

/** Eine offene Änderung: `start` zählt im ganzen Text, `raw` ist die Marke, wie sie dasteht (Beleg für die Entscheidung). */
export interface PageChange { start: number; raw: string; author: string }
export interface PagePart { kind: "same" | "ins" | "del"; text: string; highlight?: true; change?: PageChange; /** Am letzten Stück einer Änderung stehen die Knöpfe. */ last?: true }
export interface PageNote { author: string; text: string }
export interface PageRow { parts: PagePart[]; notes: PageNote[] }
export type PageModel = { ok: true; rows: PageRow[] } | { ok: false; reason: ReviewStoreError };

export function pageModel(text: string): PageModel {
  const model = diachronicReview.readReview(text);
  if ("error" in model) return { ok: false, reason: model.error };
  const split = splitDoc(text);
  if (!split.ok) return { ok: false, reason: split.reason };
  const body = split.parts.body;
  const changes = new Map(model.marks.map((m) => [m.mark.start, m]));
  const notes = new Map<number, PageNote[]>();
  const marks = new Map<number, CriticMark>(model.marks.map((m) => [m.mark.start, m.mark]));
  for (const thread of model.threads) {
    for (const { mark } of thread.comments) marks.set(mark.start, mark);
    if (thread.anchor) marks.set(thread.anchor.start, thread.anchor);
    if (thread.resolved) continue;
    const at = thread.anchor ?? thread.comments[0]?.mark;
    if (!at) continue;
    notes.set(at.start, [...(notes.get(at.start) ?? []), ...thread.comments.map((c) => ({ author: c.entry?.author ?? "", text: c.mark.text }))]);
  }

  const rows: PageRow[] = [{ parts: [], notes: [] }];
  const push = (part: PagePart): void => {
    part.text.split("\n").forEach((line, i) => {
      if (i > 0) rows.push({ parts: [], notes: [] });
      if (line !== "") rows[rows.length - 1]?.parts.push({ ...part, text: line.replace(/\r$/, "") });
    });
  };
  let pos = 0;
  for (const mark of [...marks.values()].sort((a, b) => a.start - b.start)) {
    if (mark.start < pos) continue;
    push({ kind: "same", text: body.slice(pos, mark.start) });
    pos = mark.end;
    const found = changes.get(mark.start);
    const change: PageChange | undefined = found
      ? { start: model.bodyStart + mark.start, raw: body.slice(mark.start, mark.end), author: found.entry?.author ?? "" }
      : undefined;
    const base = change ? { change } : {};
    if (mark.kind === "insertion") push({ kind: "ins", text: mark.text, ...base, last: true });
    else if (mark.kind === "deletion") push({ kind: "del", text: mark.text, ...base, last: true });
    else if (mark.kind === "substitution") { push({ kind: "del", text: mark.text, ...base }); push({ kind: "ins", text: mark.replacement ?? "", ...base, last: true }); }
    else if (mark.kind === "highlight") push({ kind: "same", text: mark.text, highlight: true });
    const note = notes.get(mark.start);
    if (note) rows[rows.length - 1]?.notes.push(...note);
  }
  push({ kind: "same", text: body.slice(pos) });
  // Was hinter dem Metadaten-Block steht, gehört zur Notiz und wird mitgezeigt (ohne Knöpfe: dort wird nicht geprüft).
  if (split.parts.tail.trim() !== "") push({ kind: "same", text: `\n${split.parts.tail.trim()}` });
  return { ok: true, rows };
}
