// vendored from obsidian-kit@0.172.0, src/apps/diachronic/core/exchange.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { resolveAll, stripComments } from "../../../kit/critic-markup";
import { comparableDoc, readDocMeta, writeDocMeta } from "./doc-meta";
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

const comparable = (s: string): string => comparableDoc(s).replace(/\r\n/g, "\n");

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
    if (lastOutgoing !== null && comparable(incoming) === comparable(lastOutgoing)) return { ok: false, reason: "unchanged" };
  }
  const same = comparable(current) === comparable(incoming);
  if (!same && (lastOutgoing === null || comparable(current) !== comparable(lastOutgoing))) return { ok: false, reason: "both-changed", ours: current, theirs: incoming, base: lastOutgoing };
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

export type PrepareSend = { ok: true; /** Für die Notiz. */ text: string; /** Für die Gegenseite: die Angaben im Wortlaut. */ outgoing: string; meta: DocMeta } | { ok: false; reason: string };

/** Zurückschicken: Runde hochzählen, den Namen einmal zu den Beteiligten, Status „in Prüfung“, ins Frontmatter geschrieben. */
export function prepareSend(text: string, meta: DocMeta, author: string): PrepareSend {
  const next: DocMeta = {
    ...meta,
    round: meta.round + 1,
    status: "in-review",
    participants: meta.participants.includes(author) ? meta.participants : [...meta.participants, author],
  };
  const r = writeDocMeta(text, next);
  const out = writeDocMeta(text, next, { plain: true });
  return r.ok && out.ok ? { ok: true, text: r.content, outgoing: out.content, meta: next } : { ok: false, reason: r.ok ? "frontmatter" : r.reason };
}
