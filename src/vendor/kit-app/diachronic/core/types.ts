// vendored from obsidian-kit@0.171.0, src/apps/diachronic/core/types.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { TextQuote } from "../../../kit/text-anchor";

export type DocStatus = "draft" | "in-review" | "released";

export interface DocMeta {
  id: string;
  version: string | null;
  round: number;
  status: DocStatus;
  participants: string[];
}

/** Frontmatter-Schlüssel wörtlich (Spec § 8.3); die Reihenfolge ist die, in der sie angelegt werden. */
export const FM_KEYS = {
  id: "diachronic-id",
  version: "diachronic-version",
  round: "diachronic-round",
  status: "diachronic-status",
  participants: "diachronic-participants",
} as const;

export type EntryKind = "insertion" | "deletion" | "substitution" | "comment";
export type EntryState = "open" | "accepted" | "rejected" | "resolved";

export interface ZoneEntry {
  id: string;
  kind: EntryKind;
  author: string;
  /** ISO 8601 in UTC mit `Z`. */
  time: string;
  round: number;
  state: EntryState;
  quote: TextQuote;
  thread?: string;
}

/**
 * Zaunname und Hinweis der Stand-Dateien (Kit `pure/stand-file`). Beides steht in bestehenden Dateien und darf sich nicht ändern.
 */
export const STAND_FORMAT = {
  fence: "diachronic-stand",
  hint: "This file is a saved stand of a note, kept by the Diachronic plugin. Do not edit it.",
} as const;
