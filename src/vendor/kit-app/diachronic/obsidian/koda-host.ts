// vendored from obsidian-kit@0.159.2, src/apps/diachronic/obsidian/koda-host.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der Obsidian-Teil der Koda-Werkzeuge (`core/koda-tools.ts`): Notiz lesen und schreiben, Stand „vor Koda-Runde“. Dieselben Schreibwege wie die Befehle.
import { TFile } from "obsidian";
import { noteReviewSource } from "../../../kit-obsidian/critic-review-panel";
import type { KodaHost } from "../core/koda-tools";
import type { DocMeta } from "../core/types";
import type { CommandDeps } from "./commands";
import { readText } from "./commands";
import { docFor, writeDoc } from "./editor-io";
import type { StandInput } from "./stand-setup";
import { KODA_AUTHOR } from "../core/koda-tools";

const kodaStand = (path: string, meta: DocMeta): StandInput => ({ note: path, reason: "before-koda", author: KODA_AUTHOR, round: meta.round, version: meta.version });

/** `deps` kommt erst mit `load()`; davor ist das Plugin für Koda nicht da. */
export function createKodaHost(deps: () => CommandDeps | null): KodaHost {
  const fileAt = (d: CommandDeps, path: string): TFile | null => {
    const f = d.app.vault.getAbstractFileByPath(path);
    return f instanceof TFile && f.extension === "md" ? f : null;
  };
  return {
    ready: () => deps() !== null,
    now: () => (deps()?.now() ?? new Date()),
    newId: () => deps()!.newId(),
    async readNote(path) {
      const d = deps();
      const f = d && fileAt(d, path);
      return d && f ? { ok: true, text: await readText(d, docFor(d.app, f)) } : { ok: false };
    },
    async standPaths(docId, path, text, meta) {
      const d = deps()!;
      const plan = await d.stands.plan(docId, text, kodaStand(path, meta));
      // Die Dateinamen neuer Stände entstehen erst beim Schreiben: ihre Ordner stehen als Muster, vorhandene Dateien, die neu geschrieben werden, als Pfad.
      const dirs = [plan.folder, ...(plan.noteFolder === null ? [] : [plan.noteFolder])].map((p) => `${p.replace(/\/+$/, "")}/*`);
      return [...dirs, ...plan.rewrites];
    },
    sidePaths(path) {
      const d = deps();
      if (!d) return [];
      const own = `${d.app.vault.configDir}/plugins/${d.pluginId}`;
      const root = d.settings().standFolder.replace(/\/+$/, "");
      // Snapshot ohne Editor, Einstellungsdatei (Hinweis zum Ausblenden der Stände) und die Ordner, die die Ablage anlegt.
      return [`${own}/snapshots/by-file/${path}/*`, `${own}/data.json`, root, `${root}/*`];
    },
    async saveStand(docId, path, text, meta) {
      await deps()!.stands.add(docId, text, kodaStand(path, meta));
    },
    async writeNote(path, mode, edit) {
      const d = deps()!;
      const f = fileAt(d, path);
      if (!f) return { ok: false, reason: "not-found" };
      let reason = "";
      const out = mode === "edit"
        ? await writeDoc(d.app, docFor(d.app, f), (text) => { const r = edit(text); if (!r.ok) reason = r.reason; return r; })
        : await noteReviewSource(d.app, f, { pluginId: d.pluginId }).write((text) => {
          const r = edit(text);
          if (r.ok) return r;
          reason = r.reason;
          return { ok: false, reason: "stale" };
        });
      return out.ok ? { ok: true } : { ok: false, reason: reason !== "" ? reason : out.reason };
    },
  };
}
