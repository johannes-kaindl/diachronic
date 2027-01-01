// vendored from obsidian-kit@0.178.0, src/apps/diachronic/obsidian/stand-setup.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { parseYaml, type App } from "obsidian";
import { createStandStore, type StandStore as KitStandStore } from "../../../kit-obsidian/stand-store";
import { commitNotePath, renderCommitNote } from "../core/commit-note";
import { isAnchor, standId, standName, type StandNameStrings, type StandReason } from "../core/stand-plan";
import { STAND_FORMAT } from "../core/types";

export interface StandInput {
  /** Vault-Pfad der Notiz, zu der der Stand gehört: die Commit-Notiz verlinkt sie. */
  note: string;
  reason: StandReason;
  author: string;
  round: number;
  version: string | null;
  custom?: string;
}

export type StandStore = KitStandStore<StandInput>;

/**
 * Commit-Notizen (`core/commit-note.ts`): je Stand eine Notiz mit Frontmatter für Bases. `folder` ist der Ordner dafür; `onFailed` hört, wenn eine Notiz
 * nicht geschrieben werden konnte — der Stand ist dann schon gespeichert und bleibt, die Notiz ist eine Auswertungshilfe und kein Grund, ihn zu verlieren.
 */
export interface CommitNotes {
  folder: () => string;
  onFailed?: (path: string, error: unknown) => void;
}

/** Die Kit-Ablage mit Diachronics Kennungen, Namen, Ankern und Commit-Notizen. */
export function createDiachronicStandStore(app: App, folder: () => string, strings: StandNameStrings, now: () => Date, newId: () => string, onRootCreated?: () => void, commits?: CommitNotes, onWritten?: (path: string) => void): StandStore {
  return createStandStore<StandInput>(app, {
    owner: "diachronic",
    folder,
    format: STAND_FORMAT,
    now,
    newId,
    describe: (input, unique) => {
      const named = input.reason === "manual" && input.custom !== undefined && input.custom.trim() !== "";
      return {
        id: standId(input.reason, input.round, unique),
        author: input.author,
        name: standName(input.reason, input.round, input.version, strings, input.custom),
        anchor: isAnchor(input.reason) || named,
      };
    },
    onRootCreated,
    notes: commits && {
      folder: commits.folder,
      onFailed: commits.onFailed,
      render: (stand, input, dir) => ({ path: commitNotePath(dir, stand.meta.id), content: renderCommitNote(stand, input.note, input.version, parseYaml) }),
    },
    onWritten,
  });
}
