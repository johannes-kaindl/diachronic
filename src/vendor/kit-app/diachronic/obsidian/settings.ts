// vendored from obsidian-kit@0.168.0, src/apps/diachronic/obsidian/settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { PluginSettingTab, type App, type Plugin, type Setting, type SettingDefinitionItem } from "obsidian";
import { commitFolderOf } from "../core/commit-note";
import { DEFAULT_SETTINGS, REVIEW_VIEWS, type DiachronicSettings, type ReviewView } from "../core/settings";
import { folderHideSettingDefinition } from "../../../kit-obsidian/folder-hide";
import { installSettingsOverviewRefresh, settingsOverviewDefinitions, type SettingsArea } from "../../../kit-obsidian/settings-overview";
import { installUpdateOnShow } from "../../../kit-obsidian/settings_walker";
import type { LlmConnection } from "../../../kit-obsidian/llm-connection";
import { settingBodyHost } from "../../../kit-obsidian/setting-body-host";
import { getLang, t } from "../../../kit/i18n";

/** Was der Tab vom Plugin braucht: die Werte und das Speichern (das auch den Ordner-Schalter und den Editor nachzieht). */
export interface SettingsHost {
  settings: DiachronicSettings;
  llm: Pick<LlmConnection, "renderSettings" | "hideSettings">;
  saveSettings(): Promise<void>;
}

/** Deklarative Einstellungen: der Host zeichnet aus `getSettingDefinitions()` (Floor 1.15.1, kein `display()`). */
export class DiachronicSettingTab extends PluginSettingTab {
  private readonly uninstallRefresh: () => void;
  private readonly uninstallOverview: () => void;
  private readonly host: SettingsHost;

  constructor(app: App, plugin: Plugin, host: SettingsHost = plugin as Plugin & SettingsHost) {
    super(app, plugin);
    this.host = host;
    // Der Platzhalter des Commit-Ordners hängt vom Stände-Ordner ab: beim erneuten Zeigen die Definitionen neu lesen.
    this.uninstallRefresh = installUpdateOnShow(this);
    this.uninstallOverview = installSettingsOverviewRefresh(this, () => this.areas());
  }

  override hide(): void {
    super.hide?.();
    this.host.llm.hideSettings();
  }

  /** Beim Entladen die Haken wieder lösen. */
  dispose(): void { this.uninstallOverview(); this.uninstallRefresh(); }

  /** Die Bereiche der Seite: Fachbereich „Autor“, dann Ablage und Darstellung (Einstellungs-Angleichung Runde 2). Wenige Zeilen: Abschnitte statt Unterseiten. */
  private areas(): SettingsArea[] {
    const lang = getLang();
    const s = this.host.settings;
    return [
      { kind: "fach", name: t("set.area.author"), desc: t("set.area.authorDesc"), items: [
        { name: t("set.authorName"), desc: t("set.authorNameDesc"), control: { type: "text", key: "authorName", placeholder: t("set.authorNamePlaceholder") } },
      ] },
      { kind: "storage", items: [
        { name: t("set.standFolder"), desc: t("set.standFolderDesc"), control: { type: "folder", key: "standFolder", placeholder: DEFAULT_SETTINGS.standFolder } },
        // Der Platzhalter des Commit-Ordners hängt vom Stände-Ordner ab (siehe `installUpdateOnShow`).
        { name: t("set.commitFolder"), desc: t("set.commitFolderDesc"), control: { type: "folder", key: "commitFolder", placeholder: commitFolderOf(s.standFolder, "") } },
        // Vorgabe „ausgeblenden“ bleibt: die Stände verwaltet das Plugin, der Mensch bearbeitet sie nicht von Hand (D6).
        folderHideSettingDefinition({ key: "hideStandFolder", defaultValue: DEFAULT_SETTINGS.hideStandFolder, folder: lang === "de" ? "Stände-Ordner" : "stand folder", path: s.standFolder, lang }),
      ] },
      { kind: "appearance", items: [
        { name: t("set.reviewView"), desc: t("set.reviewViewDesc"), control: { type: "dropdown", key: "reviewView", options: { cards: t("set.reviewView.cards"), inline: t("set.reviewView.inline"), page: t("set.reviewView.page") } } },
        { name: t("set.colorByAuthor"), desc: t("set.colorByAuthorDesc"), control: { type: "toggle", key: "colorByAuthor" } },
      ] },
      { kind: "connection", items: [
        { name: t("set.model"), desc: t("set.modelDesc"), render: (setting: Setting) => { this.host.llm.renderSettings(settingBodyHost(setting), { lang }); } },
      ] },
    ] as SettingsArea[];
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return settingsOverviewDefinitions({ help: { repo: "diachronic" }, areas: this.areas(), lang: getLang() });
  }

  getControlValue(key: string): string | boolean | undefined {
    const s = this.host.settings;
    switch (key) {
      case "authorName": return s.authorName;
      case "standFolder": return s.standFolder;
      case "commitFolder": return s.commitFolder;
      case "hideStandFolder": return s.hideStandFolder;
      case "colorByAuthor": return s.colorByAuthor;
      case "reviewView": return s.reviewView;
      default: return undefined;
    }
  }

  setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.host.settings;
    switch (key) {
      case "authorName": s.authorName = typeof value === "string" ? value.trim() : s.authorName; break;
      // Ein leerer Ordner würde Stände in den Vault-Stamm schreiben: dann gilt der Standard.
      case "standFolder": s.standFolder = typeof value === "string" && value.trim() !== "" ? value.trim() : DEFAULT_SETTINGS.standFolder; break;
      // Leer ist erlaubt und heißt: der Unterordner des Stände-Ordners (anders als beim Stände-Ordner, der nie der Vault-Stamm sein darf).
      case "commitFolder": s.commitFolder = typeof value === "string" ? value.trim() : s.commitFolder; break;
      case "hideStandFolder": s.hideStandFolder = value === true; break;
      case "colorByAuthor": s.colorByAuthor = value === true; break;
      case "reviewView": if (REVIEW_VIEWS.includes(value as ReviewView)) s.reviewView = value as ReviewView; break;
      default: return Promise.resolve();
    }
    return this.host.saveSettings();
  }
}
