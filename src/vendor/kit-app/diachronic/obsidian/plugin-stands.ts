// vendored from obsidian-kit@0.149.0, src/apps/diachronic/obsidian/plugin-stands.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Stände, die Plugins vor ihren Änderungen an der Datei gesichert haben (Design Runde A, F3: jedes Plugin zeigt seine eigenen, Diachronic alle), unter den Ständen der Notiz.
//
// - **Nur lesend für fremde Plugins:** gelistet mit `listSnapshotsAcross`, angesehen im Kit-Fenster „Stände dieser Datei“ mit `readOnly`. Nichts wird in einem fremden Ordner geschrieben, gelöscht oder ausgedünnt,
//   und die Notiz bekommt weder Kennung noch Text. Zurückholen geht beim Plugin, das gesichert hat. Diachronics eigene Kit-Stände (vor einer Entscheidung ohne Editor) lassen sich hier zurückholen.
// - **Fremde Ordner sind Eingaben:** Namen und Texte erscheinen nur als Text (`version-list`, `redline`); die Prüfung von Pfaden und Manifesten liegt im Kit.
import type { App } from "obsidian";
import { listSnapshotsAcross, type PluginSnapshots } from "../../../kit-obsidian/snapshot-across";
import { openSnapshotBrowser } from "../../../kit-obsidian/snapshot-browser";
import type { RunLegacy } from "../../../kit-obsidian/run-snapshot";
import { buildVersionList, type VersionListItem } from "../../../kit-obsidian/version-list";
import { errorMessage } from "../../../kit/error-message";
import { formatBytes } from "../../../kit/format-bytes";
import { getLang, t } from "../../../kit/i18n";
import type { CommandDeps } from "./commands";

/** Alte Lauf-Ordner, die die Träger von `run-snapshot` selbst mitlesen (`apps/transmute` und `apps/settings-assistant` `LEGACY`; vault-crews bis zu seinem Umzug auf den Kit-Lauf, Format im Kopf von `run-snapshot`). */
export const RUN_LEGACY: Readonly<Record<string, RunLegacy>> = {
  transmute: { format: "transmute", dir: "snapshots" },
  "settings-assistant": { format: "settings-assistant", dir: "snapshots" },
  "vault-crews": { format: "vault-crews", dir: "undo" },
};

export type PluginStands = { ok: true; plugins: PluginSnapshots[] } | { ok: false; why: string };

export async function loadPluginStands(deps: CommandDeps, path: string): Promise<PluginStands> {
  try {
    return { ok: true, plugins: await listSnapshotsAcross(deps.app, { path, legacy: RUN_LEGACY }) };
  } catch (error) {
    return { ok: false, why: errorMessage(error) };
  }
}

/** Der alte Lauf-Ordner eines Plugins; nur eigene Schlüssel zählen (eine Plugin-ID wie `constructor` ist kein Eintrag). */
function legacyOf(id: string): RunLegacy | undefined {
  return Object.prototype.hasOwnProperty.call(RUN_LEGACY, id) ? RUN_LEGACY[id] : undefined;
}

function pluginName(app: App, id: string): string {
  const manifests = (app as unknown as { plugins?: { manifests?: Record<string, { name?: unknown } | undefined> } }).plugins?.manifests;
  const name = manifests && Object.prototype.hasOwnProperty.call(manifests, id) ? manifests[id]?.name : undefined;
  return typeof name === "string" && name !== "" ? name : id;
}

interface Row { pluginId: string; time: number; meta: string; open: { stand: string } | { run: string } }

function rowsOf(p: PluginSnapshots): Row[] {
  const files: Row[] = p.files.map((f) => ({
    pluginId: p.pluginId, time: f.time, open: { stand: f.id },
    meta: f.size === undefined ? t("plugins.version") : `${t("plugins.version")} · ${formatBytes(f.size)}`,
  }));
  const runs: Row[] = p.runs.map((r) => ({
    pluginId: p.pluginId, time: r.time, open: { run: r.id },
    meta: r.manifest.entries.length === 1 ? t("plugins.runOne") : t("plugins.runMany", r.manifest.entries.length),
  }));
  return [...files, ...runs].sort((a, b) => b.time - a.time);
}

/** Zeichnet den Abschnitt unter die Stände der Notiz; ohne Gesichertes und ohne Störung zeichnet er nichts. */
export function drawPluginStands(root: HTMLElement, deps: CommandDeps, path: string, loaded: PluginStands, onRestored: () => void): void {
  const unreadable = loaded.ok ? loaded.plugins.reduce((n, p) => n + p.unreadable, 0) : 0;
  const rows = loaded.ok ? loaded.plugins.flatMap(rowsOf) : [];
  if (loaded.ok && rows.length === 0 && unreadable === 0) return;
  const box = root.createDiv({ cls: "diachronic-plugin-stands" });
  if (!loaded.ok) { box.createDiv({ cls: "diachronic-stands-hint mod-warning", text: t("plugins.failed", loaded.why) }); return; }
  if (unreadable > 0) box.createDiv({ cls: "diachronic-stands-hint mod-warning", text: t(unreadable === 1 ? "plugins.unreadableOne" : "plugins.unreadable", unreadable) });
  if (rows.length === 0) return;
  const items: VersionListItem[] = rows.map((r) => ({ label: deps.when(new Date(r.time).toISOString()), meta: r.meta, group: pluginName(deps.app, r.pluginId) }));
  buildVersionList(box, {
    mode: "action", minItems: 1, heading: t("plugins.heading"), items,
    onSelect: (i) => {
      const row = rows[i];
      if (!row) return;
      const own = row.pluginId === deps.pluginId;
      const lang = getLang();
      openSnapshotBrowser(deps.app, {
        pluginId: row.pluginId, path, legacy: legacyOf(row.pluginId), open: row.open, readOnly: !own, onRestored,
        strings: { lang, title: t("plugins.title", pluginName(deps.app, row.pluginId)) },
      });
    },
  });
  // Unter der Liste, damit die Überschrift den Abschnitt eröffnet.
  box.createDiv({ cls: "diachronic-stands-hint", text: t("plugins.hint") });
}
