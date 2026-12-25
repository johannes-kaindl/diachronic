// vendored from obsidian-kit@0.168.0, src/apps/diachronic/core/exchange.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { resolveAll, stripComments } from "../../../kit/critic-markup";
import { readDocMeta, writeDocMeta } from "./doc-meta";
import type { DocMeta } from "./types";

export type IncomingKind = "known" | "unknown-id" | "no-id";

/** Was eine neu angekommene Datei ist: eine Runde eines bekannten Dokuments, ein Dokument mit fremder Kennung, oder eine Datei ohne Kennung. */
export function classifyIncoming(incoming: DocMeta | null, isKnown: (docId: string) => boolean): IncomingKind {
  if (incoming === null) return "no-id";
  return isKnown(incoming.id) ? "known" : "unknown-id";
}

export type TakeOver =
  /** `text` gehört in die bestehende Notiz. */
  | { ok: true; text: string; round: number }
  | { ok: false; reason: "both-changed"; ours: string; theirs: string; base: string | null }
  /** Die Datei ist aus einer früheren Runde, oder sie steht unverändert so da, wie sie hinausging. */
  | { ok: false; reason: "older-round" | "unchanged" };

const lf = (s: string): string => s.replace(/\r\n/g, "\n");

/**
 * Darf die zurückgekommene Datei die Notiz ersetzen? Nur, wenn die eigene Notiz seit dem letzten Ausgang unverändert ist.
 * Eine Datei aus einer früheren Runde oder eine gegenüber der Basis unveränderte ersetzt nichts (so wird auch eine vertauschte Richtung erkannt).
 * Ohne bekannte Basis gilt die eigene Notiz als möglicherweise geändert. `fresh`: die Notiz trägt keine Vorgeschichte (in Notiz übernehmen).
 */
export function planTakeOver(current: string, lastOutgoing: string | null, incoming: string, fresh = false): TakeOver {
  const mine = readDocMeta(current);
  const theirs = readDocMeta(incoming);
  if (!fresh) {
    if (mine && theirs && theirs.round < mine.round) return { ok: false, reason: "older-round" };
    if (lastOutgoing !== null && lf(incoming) === lf(lastOutgoing)) return { ok: false, reason: "unchanged" };
  }
  const same = lf(current) === lf(incoming);
  if (!same && (lastOutgoing === null || lf(current) !== lf(lastOutgoing))) return { ok: false, reason: "both-changed", ours: current, theirs: incoming, base: lastOutgoing };
  return { ok: true, text: incoming, round: theirs?.round ?? (mine?.round ?? 1) + 1 };
}

/**
 * Enthält der ankommende Text Änderungen, die nicht als Vorschläge markiert sind? Verglichen wird der Text ohne Kommentare und
 * Hervorhebungen (ein Kommentar ändert keinen Text), und zwar mit allen Marken abgelehnt und mit allen angenommen: Gleichheit in
 * einer der beiden Lesarten heißt, dass sich nur Marken oder Entscheidungen über Marken unterscheiden. Eine freie Änderung neben
 * Marken verfehlt beide. (Gemessen im GUI-Smoke: ein Rücklauf, der nur einen Kommentar trug, löste sonst den Eingangsvergleich aus.)
 */
export function unmarkedChanges(incomingBody: string, lastOutgoingBody: string): boolean {
  const a = stripComments(incomingBody);
  const b = stripComments(lastOutgoingBody);
  return resolveAll(a, "reject") !== resolveAll(b, "reject") && resolveAll(a, "accept") !== resolveAll(b, "accept");
}

export type PrepareSend = { ok: true; text: string; meta: DocMeta } | { ok: false; reason: string };

/** Zurückschicken: Runde hochzählen, den Namen einmal zu den Beteiligten, Status „in Prüfung“, ins Frontmatter geschrieben. */
export function prepareSend(text: string, meta: DocMeta, author: string): PrepareSend {
  const next: DocMeta = {
    ...meta,
    round: meta.round + 1,
    status: "in-review",
    participants: meta.participants.includes(author) ? meta.participants : [...meta.participants, author],
  };
  const r = writeDocMeta(text, next);
  return r.ok ? { ok: true, text: r.content, meta: next } : { ok: false, reason: r.reason };
}
