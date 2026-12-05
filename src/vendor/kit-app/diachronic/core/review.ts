// vendored from obsidian-kit@0.130.0, src/apps/diachronic/core/review.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Prüfung der Notiz ist seit Welle 42 (K-C) der Kern in code-kit `critic-review` (hier entstanden, dorthin gehoben); Diachronic gibt ihm seine Ablage, den Metadaten-Block (`meta-zone`):
// Entscheidungen und „Erledigt“ stehen dort als Zustand der Einträge, aus dem Text verschwindet nur die entschiedene Marke. Entscheidungen, Kommentare und Karten ruft jeder Aufrufer direkt an `diachronicReview`.
import { criticReview, reviewAuthorSlot, type ReviewStore } from "../../../kit/critic-review";
import { joinDoc, splitDoc } from "./meta-zone";
import type { DocMeta } from "./types";

export const diachronicStore: ReviewStore = {
  split(text) {
    const s = splitDoc(text);
    return s.ok ? { ok: true, parts: s.parts } : s;
  },
  join: (parts) => joinDoc(parts),
  keepsEntries: true,
};

export const diachronicReview = criticReview(diachronicStore);

/** Der Platz 0–5 eines Autors für „Farbe je Autor“: seine Stelle bei den Beteiligten, sonst ein stabiler Wert aus dem Namen. */
export const authorSlotOf = (author: string, meta: DocMeta | null): number => reviewAuthorSlot(author, meta?.participants ?? []);
