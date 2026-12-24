// vendored from obsidian-kit@0.164.4, src/apps/diachronic/core/marking.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { markChanges, type MarkChangesRefusal } from "../../../kit/critic-compare";
import { parseCritic, resolveAll, type CriticKind } from "../../../kit/critic-markup";
import type { FrontmatterPatchResult } from "../../../kit/frontmatter-patch";
import { quoteAt, type TextQuote } from "../../../kit/text-anchor";
import { writeDocMeta } from "./doc-meta";
import { joinDoc, splitDoc } from "./meta-zone";
import type { DocMeta, EntryKind, ZoneEntry } from "./types";

export interface MarkInput {
  /** Die ganze Notiz, wie sie jetzt ist. */
  text: string;
  /** Der Text des Eingangs der Runde, ohne Frontmatter und ohne Metadaten-Block. */
  baseBody: string;
  author: string;
  /** ISO 8601 in UTC mit `Z`. */
  time: string;
  round: number;
  newId: () => string;
  /** Ablehnungs-Gedächtnis (Spec § 8.2): die abgelehnten Vorschläge dieser Runde ({@link rejectedIn}). Ein solcher Vorschlag wird nicht noch einmal gesetzt, an seiner Stelle bleibt der Ausgangstext; `skipped` nennt ihn. */
  rejected?: readonly Rejection[];
}

export interface Rejection { kind: EntryKind; quote: TextQuote }

/** Die in dieser Runde abgelehnten Vorschläge, gleich von wem. */
export function rejectedIn(entries: readonly ZoneEntry[], round: number): Rejection[] {
  return entries.filter((e) => e.state === "rejected" && e.round === round && e.kind !== "comment").map((e) => ({ kind: e.kind, quote: e.quote }));
}

/** Das Umfeld direkt an der Stelle, höchstens 12 Zeichen und nur bis zur nächsten Marke: was weiter weg steht, hat sich inzwischen oft entschieden. */
const NEAR = 12;
const nearBefore = (prefix: string): string => prefix.slice(-NEAR).split("}").pop() ?? "";
const nearAfter = (suffix: string): string => suffix.slice(0, NEAR).split("{")[0] ?? "";

/** „Derselbe Vorschlag“ heißt gleiche Art, gleicher Rohtext der Marke und gleiches Umfeld: dieselbe Ersetzung an anderer Stelle ist ein neuer Vorschlag. */
function isRejected(rejected: readonly Rejection[], kind: EntryKind, here: TextQuote): boolean {
  return rejected.some((r) => {
    if (r.kind !== kind || r.quote.exact !== here.exact) return false;
    const [a, b] = [nearBefore(r.quote.prefix ?? ""), nearBefore(here.prefix ?? "")];
    const [c, d] = [nearAfter(r.quote.suffix ?? ""), nearAfter(here.suffix ?? "")];
    return (a.endsWith(b) || b.endsWith(a)) && (c.startsWith(d) || d.startsWith(c));
  });
}

/**
 * Die Vergleichsbasis mit den inzwischen getroffenen Entscheidungen: eine Marke der Basis, deren Eintrag angenommen oder abgelehnt ist, wird ebenso aufgelöst.
 * Sonst gälte jede entschiedene Stelle beim nächsten Vergleich als unmarkierte Änderung. Bei mehreren gleichen Marken zählt die Reihenfolge der Einträge.
 */
export function settledBase(baseBody: string, entries: readonly ZoneEntry[]): string {
  const open = [...entries];
  let out = "";
  let pos = 0;
  for (const mark of parseCritic(baseBody, { skipFrontmatter: false }).marks) {
    if (KIND_OF[mark.kind] === undefined) continue;
    const raw = baseBody.slice(mark.start, mark.end);
    const here = quoteAt(baseBody, mark.start, mark.end);
    let at = open.findIndex((e) => e.quote.exact === raw && nearBefore(e.quote.prefix ?? "") === nearBefore(here.prefix ?? ""));
    if (at < 0) at = open.findIndex((e) => e.quote.exact === raw);
    const [entry] = at < 0 ? [] : open.splice(at, 1);
    if (entry?.state !== "accepted" && entry?.state !== "rejected") continue;
    out += baseBody.slice(pos, mark.start) + resolveAll(raw, entry.state === "accepted" ? "accept" : "reject");
    pos = mark.end;
  }
  return out + baseBody.slice(pos);
}

export type MarkResult =
  | { ok: true; text: string; added: ZoneEntry[]; exact: boolean; skipped: string[] }
  | { ok: false; reason: MarkChangesRefusal | "zone-broken" | "zone-unreadable" | "nothing-changed"; at: number; skipped?: string[] };

const KIND_OF: Partial<Record<CriticKind, EntryKind>> = { insertion: "insertion", deletion: "deletion", substitution: "substitution" };

/**
 * Vergleicht den Text der Notiz Wort für Wort mit dem Eingang der Runde und schreibt die Unterschiede als Vorschläge in den Text,
 * dazu je Vorschlag einen Eintrag im Metadaten-Block. Frontmatter bleibt byte-gleich; ältere Einträge und Marken bleiben, wie sie sind.
 * Die Rundlauf-Probe (alle annehmen = jetziger Text, alle ablehnen = Eingang) läuft im Kit vor der Rückgabe; schlägt sie fehl,
 * kommt eine Ablehnung und nichts wird geschrieben.
 */
export function markRound(input: MarkInput): MarkResult {
  const split = splitDoc(input.text);
  if (!split.ok) return { ok: false, reason: split.reason, at: 0 };
  const { parts } = split;
  const r = markChanges(input.baseBody, parts.body);
  if (!r.ok) return r;
  if (r.added.length === 0) return { ok: false, reason: "nothing-changed", at: 0 };
  // Abgelehntes (Gedächtnis) zurück auf den Ausgangstext; die Stellen der übrigen Marken verschieben sich dabei.
  let body = "";
  let pos = 0;
  const skipped: string[] = [];
  const kept: { kind: EntryKind; start: number; end: number }[] = [];
  for (const mark of [...r.added].sort((a, b) => a.start - b.start)) {
    const kind = KIND_OF[mark.kind];
    const raw = r.text.slice(mark.start, mark.end);
    body += r.text.slice(pos, mark.start);
    pos = mark.end;
    if (kind !== undefined && input.rejected && isRejected(input.rejected, kind, { exact: raw, prefix: body, suffix: r.text.slice(mark.end) })) {
      body += resolveAll(raw, "reject");
      skipped.push(raw);
      continue;
    }
    if (kind !== undefined) kept.push({ kind, start: body.length, end: body.length + raw.length });
    body += raw;
  }
  body += r.text.slice(pos);
  if (kept.length === 0) return { ok: false, reason: "nothing-changed", at: 0, skipped };
  // Nach dem Zurücknehmen die Rundlauf-Probe noch einmal: alle ablehnen muss denselben Text ergeben wie vorher.
  if (skipped.length > 0 && resolveAll(body, "reject") !== resolveAll(r.text, "reject")) return { ok: false, reason: "roundtrip", at: 0 };
  const added: ZoneEntry[] = kept.map((k) => ({
    id: input.newId(), kind: k.kind, author: input.author, time: input.time, round: input.round, state: "open",
    quote: quoteAt(body, k.start, k.end),
  }));
  const text = joinDoc({ ...parts, body, entries: [...parts.entries, ...added] });
  return { ok: true, text, added, exact: r.exact, skipped };
}

/** „Als Eingang festhalten“: Kennung, Runde 1, Status in Prüfung; die Autorin steht einmal bei den Beteiligten. */
export function startDocument(text: string, meta: Omit<DocMeta, "round" | "status"> & { author: string }): FrontmatterPatchResult {
  const participants = meta.participants.includes(meta.author) ? meta.participants : [...meta.participants, meta.author];
  return writeDocMeta(text, { id: meta.id, version: meta.version, round: 1, status: "in-review", participants }, { create: true });
}
