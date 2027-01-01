// vendored from obsidian-kit@0.178.0, src/obsidian/snapshot-across.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Stände und Läufe ALLER Plugins eines Vaults, nur lesend (Welle 42, K-A, Design Runde A, F3: jedes Plugin zeigt seine eigenen Stände, Diachronic alle).
//
// Gelesen werden `<configDir>/plugins/<id>/snapshots/by-file/` (Stände je Datei) und `by-run/` (Läufe), dazu mit `legacy` je Plugin ein alter Lauf-Ordner (`run-snapshot`).
// **Nichts wird geschrieben, verschoben oder ausgedünnt**, auch kein Altbestand übernommen. Ohne `path` fehlt den Ständen `size` (kein `stat` je Datei).
// **Fremde Ordner sind Eingaben:** Plugin-Ordner, deren Name keine Plugin-ID ist, werden übergangen; Pfade, die nicht sicher unter ihren Baum passen, und Einträge ohne Stempel oder ohne lesbares Manifest zählen in `unreadable`.
// Versiegelte Läufe (`seal` in `run-snapshot`) kann nur ihr Plugin öffnen: hier stehen sie mit `sealed: true`, nur mit Zeit, und fallen bei `path` heraus (unbekannt, welche Dateien sie betreffen).
// Den Inhalt liest man über `readFileSnapshot` bzw. `readRunPreImage` mit dem Namen des Plugins; ein Zurückholen aus fremden Ständen schreibt nur sichtbaren Vault-Inhalt (Vorgabe von `restoreFileSnapshot`).

import type { App, DataAdapter } from "obsidian";
import { isValidPluginId } from "../kit/plugin-id";
import { isSafeRunPath } from "../kit/run-manifest";
import { type FileStand, isEarlierStand, listFileSnapshots, standTime } from "./file-snapshot";
import { type RunInfo, type RunLegacy, listRuns, runTouches } from "./run-snapshot";

export interface PluginSnapshots {
  pluginId: string;
  /** Stände je Datei, neueste zuerst. */
  files: FileStand[];
  /** Läufe, neueste zuerst. */
  runs: RunInfo[];
  /** Einträge, die sich nicht lesen ließen (sie bleiben liegen). */
  unreadable: number;
}

export interface SnapshotsAcrossOptions {
  /** Plugins, die nicht gelesen werden, etwa das eigene. */
  exclude?: readonly string[];
  /** Nur Stände und Läufe, die diese Datei betreffen. */
  path?: string;
  /** Alte Lauf-Ordner je Plugin-ID (`{ "vault-crews": { format: "vault-crews", dir: "undo" } }`). */
  legacy?: Readonly<Record<string, RunLegacy>>;
}

const leaf = (p: string): string => p.slice(p.lastIndexOf("/") + 1);

/** Alle Stand-Dateien unter `tree`; der Ordner hinter `tree/` ist der Vault-Pfad. */
async function walkTree(adapter: DataAdapter, tree: string, id: (rel: string) => string): Promise<{ files: FileStand[]; unreadable: number }> {
  const files: FileStand[] = [];
  let unreadable = 0;
  const queue = [tree];
  for (let dir = queue.pop(); dir !== undefined; dir = queue.pop()) {
    const listing = await adapter.list(dir);
    queue.push(...listing.folders.filter((f) => f.startsWith(`${dir}/`)));
    for (const file of listing.files) {
      const rel = file.startsWith(`${tree}/`) ? file.slice(tree.length + 1) : "";
      const path = rel.slice(0, Math.max(0, rel.lastIndexOf("/")));
      const time = standTime(leaf(rel));
      if (time === null || !isSafeRunPath(path)) unreadable++;
      else files.push({ id: id(rel), path, time, ...(isEarlierStand(leaf(rel)) ? { earlier: true } : {}) });
    }
  }
  return { files, unreadable };
}

const newestFirst = (files: FileStand[]): FileStand[] => files.sort((a, b) => b.time - a.time || (a.id < b.id ? 1 : -1));
const fileTree = (root: string, pluginId: string): string => `${root}/${pluginId}/snapshots/by-file`;
const fileId = (rel: string): string => `snapshots/by-file/${rel}`;

/** Die Stände je Datei EINES Plugins, neueste zuerst. Anders als `listSnapshotsAcross` wirft ein Lesefehler: wer daraus ableitet, was vor dem Ausdünnen geschützt ist, darf eine halbe Liste nicht für die ganze halten. */
export async function listPluginStands(app: App, pluginId: string): Promise<FileStand[]> {
  if (!isValidPluginId(pluginId)) throw new Error(`not a safe plugin id: ${JSON.stringify(pluginId)}`);
  const adapter = app.vault.adapter;
  const tree = fileTree(`${app.vault.configDir}/plugins`, pluginId);
  if (!(await adapter.exists(tree))) return [];
  return newestFirst((await walkTree(adapter, tree, fileId)).files);
}

/** Die Stände und Läufe je Plugin, nach Plugin-ID sortiert; Plugins ohne beides fehlen. Wirft bei unsicherem `path`; Fehler eines einzelnen Plugins zählen in dessen `unreadable`. */
export async function listSnapshotsAcross(app: App, o: SnapshotsAcrossOptions = {}): Promise<PluginSnapshots[]> {
  if (o.path !== undefined && !isSafeRunPath(o.path)) throw new Error(`not a safe vault path: ${JSON.stringify(o.path)}`);
  const adapter = app.vault.adapter;
  const root = `${app.vault.configDir}/plugins`;
  if (!(await adapter.exists(root))) return [];
  const out: PluginSnapshots[] = [];
  for (const folder of (await adapter.list(root)).folders) {
    const pluginId = leaf(folder);
    if (!isValidPluginId(pluginId) || o.exclude?.includes(pluginId) === true) continue;
    const legacy = o.legacy !== undefined && Object.prototype.hasOwnProperty.call(o.legacy, pluginId) ? o.legacy[pluginId] : undefined;
    const entry: PluginSnapshots = { pluginId, files: [], runs: [], unreadable: 0 };
    try {
      if (o.path !== undefined) {
        const r = await listFileSnapshots(app, { pluginId, path: o.path });
        entry.files = r.stands;
        entry.unreadable += r.unreadable;
      } else {
        const tree = fileTree(root, pluginId);
        if (await adapter.exists(tree)) {
          const r = await walkTree(adapter, tree, fileId);
          entry.files = newestFirst(r.files);
          entry.unreadable += r.unreadable;
        }
      }
    } catch { entry.unreadable++; }
    try {
      const r = await listRuns(app, { pluginId, legacy });
      const path = o.path;
      entry.runs = path === undefined ? r.runs : r.runs.filter((run) => runTouches(run, path));
      entry.unreadable += r.unreadable;
    } catch { entry.unreadable++; }
    if (entry.files.length > 0 || entry.runs.length > 0 || entry.unreadable > 0) out.push(entry);
  }
  return out.sort((a, b) => (a.pluginId < b.pluginId ? -1 : 1));
}
