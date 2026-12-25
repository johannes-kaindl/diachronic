// vendored from obsidian-kit@0.171.0, src/obsidian/stand-store.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * stand-store — Ablage für code-kit `version-chain` im Vault: je Dokument ein Ordner `<Stände-Ordner>/<docId>/`, je Stand eine
 * Markdown-Datei (`pure/stand-file`). Optional je Stand eine zweite Notiz (z. B. mit Frontmatter für Bases).
 *
 * Kennung, Name und Anker eines neuen Standes bestimmt der Träger (`describe`), Sprache und Anlässe kennt der Baustein nicht.
 * Aus der App `diachronic`.
 */
import type { App, DataAdapter } from "obsidian";
import { isValidPluginId as isSafeId } from "../kit/plugin-id";
import { readStandFile, renderStandFile, STAND_EXT, type StandFileFormat } from "../kit/stand-file";
import { ensureDir } from "../kit/ensure-dir";
import { checkRelPath } from "../kit/rel-path";
import { addStand, type StoredStand } from "../kit/version-chain";

/** Was der Träger über einen neuen Stand entscheidet. */
export interface StandDescription {
  /** Kennung und Dateiname: nur Zeichen, die `isValidPluginId` annimmt. */
  id: string;
  author: string;
  name?: string;
  /** Anker bleiben vollständig gespeichert. */
  anchor?: boolean;
}

/** Eine zweite Datei je Stand. `onFailed` hört, wenn sie nicht geschrieben werden konnte: der Stand ist dann schon gespeichert und bleibt. */
export interface StandNotes<I> {
  folder: () => string;
  render: (stand: StoredStand, input: I, folder: string) => { path: string; content: string };
  onFailed?: (path: string, error: unknown) => void;
}

export interface StandStoreOptions<I> {
  /** Vorsatz der Fehlermeldungen (Plugin-Id). */
  owner: string;
  folder: () => string;
  format: StandFileFormat;
  now: () => Date;
  /** Zufallsteil einer Kennung, nur Buchstaben und Ziffern. */
  newId: () => string;
  /** `unique` ist der Zufallsteil (beim Vorplanen `preview`). */
  describe: (input: I, unique: string) => StandDescription;
  /** Wird gerufen, wenn der Stände-Ordner zum ersten Mal angelegt wird (nicht bei jedem Schreiben). */
  onRootCreated?: () => void;
  notes?: StandNotes<I>;
  /** Hört jede geschriebene Datei (Stand und Stand-Notiz), in der Reihenfolge des Schreibens. */
  onWritten?: (path: string) => void;
}

export interface StandPlan {
  /** Ordner der Stände dieses Dokuments. */
  folder: string;
  /** Ordner der Stand-Notizen; `null`, wenn keine geschrieben werden. */
  noteFolder: string | null;
  /** Vorhandene Stand-Dateien, die neu geschrieben würden (der bisherige Kopf wird zur Differenz). */
  rewrites: string[];
}

export interface StandStore<I> {
  /** Alle lesbaren Stände des Dokuments; beschädigte Dateien fehlen in der Rückgabe und stehen in `skippedFiles`. */
  load(docId: string): Promise<StoredStand[]>;
  /** Schreibt genau diese Stände, in dieser Reihenfolge (der neue Kopf zuerst: eine Unterbrechung lässt zwei volle Stände zurück, nie keinen). */
  save(docId: string, stands: readonly StoredStand[]): Promise<void>;
  add(docId: string, text: string, input: I): Promise<StoredStand>;
  /** Was `add` mit diesen Werten täte, ohne zu schreiben. Die Kennung des neuen Standes entsteht erst beim Schreiben; bekannt sind die Ordner und die Stand-Dateien, die dabei neu gefasst werden. */
  plan(docId: string, text: string, input: I): Promise<StandPlan>;
  /** Ist der Stände-Ordner schon angelegt? Das erste Anlegen löst `onRootCreated` aus. */
  hasRoot(): Promise<boolean>;
  /** Beschädigte oder fremde Dateien des letzten `load`: nicht lesbar, nicht in der Rückgabe. */
  readonly skippedFiles: readonly string[];
  readonly skipped: number;
  /** Lesbare Stände des letzten `load`, die nach dem Schreiben verändert wurden (Prüfsumme oder Fremdtext): geladen, aber gemeldet. */
  readonly alteredFiles: readonly string[];
  readonly altered: number;
}

export function createStandStore<I>(app: App, options: StandStoreOptions<I>): StandStore<I> {
  const { owner, folder, format, now, newId, describe, onRootCreated, notes, onWritten } = options;
  const adapter = (): DataAdapter => app.vault.adapter;
  let skippedFiles: string[] = [];
  let alteredFiles: string[] = [];

  function root(): string {
    const r = checkRelPath(folder());
    if (!r.ok) throw new RangeError(`${owner}: unusable stand folder "${folder()}" (${r.problem})`);
    return r.path;
  }

  function docDir(docId: string): string {
    if (!isSafeId(docId)) throw new RangeError(`${owner}: unsafe document id "${docId}"`);
    return `${root()}/${docId}`;
  }

  function noteDir(): string | null {
    if (!notes) return null;
    const r = checkRelPath(notes.folder());
    if (!r.ok) throw new RangeError(`${owner}: unusable note folder "${notes.folder()}" (${r.problem})`);
    return r.path;
  }

  const suffix = `.${STAND_EXT}`;
  const standPath = (dir: string, id: string): string => `${dir}/${id}${suffix}`;

  /** Der neue Stand und was seinetwegen neu geschrieben wird (der neue zuerst), ohne zu schreiben. */
  function nextStands(chain: readonly StoredStand[], docId: string, text: string, input: I, unique: string): StoredStand[] {
    return addStand(chain, text, { ...describe(input, unique), docId, time: now().toISOString() }).write;
  }

  const store: StandStore<I> = {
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
        const { stand, problems } = readStandFile(await adapter().read(path), format);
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
        if (!isSafeId(s.meta.id)) throw new RangeError(`${owner}: unsafe stand id "${s.meta.id}"`);
        await adapter().write(standPath(dir, s.meta.id), renderStandFile(s, format));
        onWritten?.(standPath(dir, s.meta.id));
      }
    },

    async add(docId, text, input) {
      const unique = newId();
      if (!/^[A-Za-z0-9]+$/.test(unique)) throw new RangeError(`${owner}: stand id part must be alphanumeric`);
      const chain = await store.load(docId);
      const notesDir = noteDir();
      const write = nextStands(chain, docId, text, input, unique);
      await store.save(docId, write);
      const fresh = write[0];
      if (!fresh) throw new Error(`${owner}: addStand returned nothing to write`);
      if (notesDir !== null) {
        let path = notesDir;
        try {
          const note = notes?.render(fresh, input, notesDir);
          if (note) {
            path = note.path;
            // Der Wirt benennt die Notiz; sie muss im Notizen-Ordner liegen, sonst überschriebe er fremde Dateien.
            const rel = checkRelPath(path);
            if (!rel.ok || !path.startsWith(`${notesDir}/`)) throw new RangeError(`${owner}: stand note outside of ${notesDir}: ${path}`);
            await ensureDir(adapter(), notesDir);
            await adapter().write(path, note.content);
            onWritten?.(path);
          }
        } catch (error) {
          notes?.onFailed?.(path, error);
        }
      }
      return fresh;
    },

    async plan(docId, text, input) {
      const dir = docDir(docId);
      const chain = await store.load(docId);
      const write = nextStands(chain, docId, text, input, "preview");
      return { folder: dir, noteFolder: noteDir(), rewrites: write.slice(1).map((s) => standPath(dir, s.meta.id)) };
    },

    async hasRoot() { return adapter().exists(root()); },
  };
  return store;
}
