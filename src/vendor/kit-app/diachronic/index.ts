// vendored from obsidian-kit@0.171.0, src/apps/diachronic/index.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Diachronic als App im Kit (Welle 42): „Änderungen nachverfolgen“ für Markdown — Stände je Notiz, Änderungen als CriticMarkup-Vorschläge, Prüf-Seitenleiste, Versionsbrowser mit Wort-Diff, Zurückschicken und Freigeben, dazu die Befehle am Obsidian-CLI.
 *  Das Plugin im Repo trägt nur Manifest, `main.ts` (Klasse `extends Plugin`, ruft `mountDiachronic`), `styles.css` (`DIACHRONIC_CSS` aus `./styles` und die Kit-Bausteine) und Doku. Kein Export über das Haupt-Barrel; vendort wird `src/apps/diachronic/` nach `src/vendor/kit-app/diachronic/`. */
import type { Plugin } from "obsidian";
import { initPluginLanguage } from "../../kit-obsidian/plugin-language";
import { DiachronicApp } from "./obsidian/app";
import { DIACHRONIC_STRINGS } from "./strings";
import { watchExternalSettings } from "../../kit-obsidian/external-settings";

export { DIACHRONIC_STRINGS, DIACHRONIC_STRINGS_EN, DIACHRONIC_STRINGS_DE } from "./strings";
export { DiachronicApp } from "./obsidian/app";
export { DiachronicView, VIEW_TYPE } from "./obsidian/view";
export { diachronicCliActions, cliState } from "./obsidian/cli";
export type { DiachronicSettings } from "./core/settings";

/** Was `mountDiachronic` am Plugin-Objekt bereitstellt (die Naht für GUI-Smoke, Aufnahme-Treiber und das Dach-Werkzeug `setPluginSetting`). */
export interface DiachronicSeam {
  settings: DiachronicApp["settings"];
  readonly stands: DiachronicApp["stands"];
  /** Werkzeug-Anbieter für Koda (Kit-Vertrag `tool-provider`). */
  readonly api: DiachronicApp["api"];
  saveSettings(): Promise<void>;
  activateView(): ReturnType<DiachronicApp["activateView"]>;
}

/** Registriert Texte, Einstellungen, Ansicht, Editor-Erweiterung, Befehle, CLI-Aktionen und Einstellungs-Tab. Aufrufort: `onload`. */
export async function mountDiachronic(plugin: Plugin): Promise<DiachronicApp> {
  // Die Sprache vor jedem sichtbaren Text: Obsidian liest Befehlsnamen nur beim Registrieren.
  initPluginLanguage({ strings: DIACHRONIC_STRINGS });
  const app = new DiachronicApp(plugin);
  Object.defineProperties(plugin, {
    settings: { get: () => app.settings, set: (v: DiachronicApp["settings"]) => { app.settings = v; }, configurable: true },
    stands: { get: () => app.stands, configurable: true },
    api: { get: () => app.api, configurable: true },
    saveSettings: { value: () => app.saveSettings(), configurable: true },
    activateView: { value: () => app.activateView(), configurable: true },
  });
  // Vor dem ersten loadData: Sync vom anderen Gerät neu einlesen (Kit `external-settings`).
  const external = watchExternalSettings(plugin, () => app.settings, (data) => { app.reloadSettings(data); });
  await external.start(() => app.load());
  return app;
}
