// vendored from obsidian-kit@0.149.0, src/apps/diachronic/obsidian/stand-store.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App, DataAdapter } from "obsidian";
import { checkRelPath } from "../../../kit/rel-path";
import { addStand, type StoredStand } from "../../../kit/version-chain";
import { isValidPluginId as isSafeId } from "../../../kit/plugin-id";
import { isAnchor, standId, standName, type StandNameStrings, type StandReason } from "../core/stand-plan";
import { readStandFile, renderStandFile } from "../core/stand-file";
import { STAND_EXT } from "../core/types";
import { commitNotePath, renderCommitNote } from "../core/commit-note";
import { ensureDir } from "../../../kit/ensure-dir";

export interface StandInput {
  /** Vault-Pfad der Notiz, zu der der Stand gehört: die Commit-Notiz verlinkt sie. */
  note: string;
  reason: StandReason;
  author: string;
  round: number;
  version: string | null;
  custom?: string;
}

export interface StandPlan {
  /** Ordner der Stände dieses Dokuments. */
  folder: string;
  /** Ordner der Stand-Notizen; `null`, wenn keine geschrieben werden. */
  commitFolder: string | null;
  /** Vorhandene Stand-Dateien, die neu geschrieben würden (der bisherige Kopf wird zur Differenz). */
  rewrites: string[];
}

export interface StandStore {
  /** Alle lesbaren Stände des Dokuments; beschädigte Dateien fehlen in der Rückgabe und stehen in `skippedFiles`. */
  load(docId: string): Promise<StoredStand[]>;
  /** Schreibt genau diese Stände, in dieser Reihenfolge (der neue Kopf zuerst: eine Unterbrechung lässt zwei volle Stände zurück, nie keinen). */
  save(docId: string, stands: readonly StoredStand[]): Promise<void>;
  add(docId: string, text: string, input: StandInput): Promise<StoredStand>;
  /** Was `add` mit diesen Werten täte, ohne zu schreiben. Die Kennung des neuen Standes entsteht erst beim Schreiben; bekannt sind die Ordner und die Stand-Dateien, die dabei neu gefasst werden. */
  plan(docId: string, text: string, input: StandInput): Promise<StandPlan>;
  /** Ist der Stände-Ordner schon angelegt? Das erste Anlegen löst `onRootCreated` aus. */
  hasRoot(): Promise<boolean>;
  /** Beschädigte oder fremde Dateien des letzten `load`: nicht lesbar, nicht in der Rückgabe. */
  readonly skippedFiles: readonly string[];
  readonly skipped: number;
  /** Lesbare Stände des letzten `load`, die nach dem Schreiben verändert wurden (Prüfsumme oder Fremdtext): geladen, aber gemeldet. */
  readonly alteredFiles: readonly string[];
  readonly altered: number;
}

/**
 * Commit-Notizen (`core/commit-note.ts`): je Stand eine Notiz mit Frontmatter für Bases. `folder` ist der Ordner dafür; `onFailed` hört, wenn eine Notiz
 * nicht geschrieben werden konnte — der Stand ist dann schon gespeichert und bleibt, die Notiz ist eine Auswertungshilfe und kein Grund, ihn zu verlieren.
 */
export interface CommitNotes {
  folder: () => string;
  onFailed?: (path: string, error: unknown) => void;
}

/** `onRootCreated`: wird gerufen, wenn der Stände-Ordner zum ersten Mal angelegt wird (nicht bei jedem Schreiben). `onWritten`: hört jede geschriebene Datei (Stand und Stand-Notiz), in der Reihenfolge des Schreibens. */
export function createStandStore(app: App, folder: () => string, strings: StandNameStrings, now: () => Date, newId: () => string, onRootCreated?: () => void, commits?: CommitNotes, onWritten?: (path: string) => void): StandStore {
  const adapter = (): DataAdapter => app.vault.adapter;
  let skippedFiles: string[] = [];
  let alteredFiles: string[] = [];

  function root(): string {
    const r = checkRelPath(folder());
    if (!r.ok) throw new RangeError(`diachronic: unusable stand folder "${folder()}" (${r.problem})`);
    return r.path;
  }

  function docDir(docId: string): string {
    if (!isSafeId(docId)) throw new RangeError(`diachronic: unsafe document id "${docId}"`);
    return `${root()}/${docId}`;
  }

  function commitDir(): string | null {
    if (!commits) return null;
    const r = checkRelPath(commits.folder());
    if (!r.ok) throw new RangeError(`diachronic: unusable commit folder "${commits.folder()}" (${r.problem})`);
    return r.path;
  }

  const suffix = `.${STAND_EXT}`;
  const standPath = (dir: string, id: string): string => `${dir}/${id}${suffix}`;

  /** Der neue Stand und was seinetwegen neu geschrieben wird (der neue zuerst), ohne zu schreiben. */
  function nextStands(chain: readonly StoredStand[], docId: string, text: string, input: StandInput, unique: string): StoredStand[] {
    const named = input.reason === "manual" && input.custom !== undefined && input.custom.trim() !== "";
    return addStand(chain, text, {
      id: standId(input.reason, input.round, unique),
      docId,
      time: now().toISOString(),
      author: input.author,
      name: standName(input.reason, input.round, input.version, strings, input.custom),
      anchor: isAnchor(input.reason) || named,
    }).write;
  }

  const store: StandStore = {
    get skippedFiles() { return skippedFiles; },
    get skipped() { return skippedFiles.length; },
    get alteredFiles() { return alteredFiles; },
    get altered() { return alteredFiles.length; },

    async load(docId) {
      const dir = docDir(docId);
      skippedFiles = [];
      alteredFiles = [];
      if (!(await adapter().exists(dir))) return [];
      const listed = await adapter().list(dir);
      const out: StoredStand[] = [];
      for (const path of listed.files.filter((f) => f.endsWith(suffix)).sort()) {
        const { stand, problems } = readStandFile(await adapter().read(path));
        if (stand === null || stand.meta.docId !== docId) { skippedFiles.push(path); continue; }
        if (problems.length > 0) alteredFiles.push(path);
        out.push(stand);
      }
      return out;
    },

    async save(docId, stands) {
      const dir = docDir(docId);
      const rootExisted = await adapter().exists(root());
      await ensureDir(adapter(), root());
      if (!rootExisted) onRootCreated?.();
      await ensureDir(adapter(), dir);
      for (const s of stands) {
        if (!isSafeId(s.meta.id)) throw new RangeError(`diachronic: unsafe stand id "${s.meta.id}"`);
        await adapter().write(standPath(dir, s.meta.id), renderStandFile(s));
        onWritten?.(standPath(dir, s.meta.id));
      }
    },

    async add(docId, text, input) {
      const unique = newId();
      if (!/^[A-Za-z0-9]+$/.test(unique)) throw new RangeError("diachronic: stand id part must be alphanumeric");
      const chain = await store.load(docId);
      const notesDir = commitDir();
      const write = nextStands(chain, docId, text, input, unique);
      await store.save(docId, write);
      const fresh = write[0];
      if (!fresh) throw new Error("diachronic: addStand returned nothing to write");
      if (notesDir !== null) {
        const path = commitNotePath(notesDir, fresh.meta.id);
        try {
          await ensureDir(adapter(), notesDir);
          await adapter().write(path, renderCommitNote(fresh, input.note, input.version));
          onWritten?.(path);
        } catch (error) {
          commits?.onFailed?.(path, error);
        }
      }
      return fresh;
    },

    async plan(docId, text, input) {
      const dir = docDir(docId);
      const chain = await store.load(docId);
      const write = nextStands(chain, docId, text, input, "preview");
      return { folder: dir, commitFolder: commitDir(), rewrites: write.slice(1).map((s) => standPath(dir, s.meta.id)) };
    },

    async hasRoot() { return adapter().exists(root()); },
  };
  return store;
}
