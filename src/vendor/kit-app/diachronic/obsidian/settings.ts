// vendored from obsidian-kit@0.126.0, src/apps/diachronic/obsidian/settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { PluginSettingTab, type App, type Plugin, type SettingDefinitionItem } from "obsidian";
import { commitFolderOf } from "../core/commit-note";
import { DEFAULT_SETTINGS, type DiachronicSettings } from "../core/settings";
import { githubHelpUrls, helpSettingDefinition } from "../../../kit-obsidian/help-setting";
import { installUpdateOnShow } from "../../../kit-obsidian/settings_walker";
import { t } from "../../../kit/i18n";

/** Was der Tab vom Plugin braucht: die Werte und das Speichern (das auch den Ordner-Schalter und den Editor nachzieht). */
export interface SettingsHost {
  settings: DiachronicSettings;
  saveSettings(): Promise<void>;
}

/** Deklarative Einstellungen: der Host zeichnet aus `getSettingDefinitions()` (Floor 1.15.1, kein `display()`). */
export class DiachronicSettingTab extends PluginSettingTab {
  private readonly uninstallRefresh: () => void;
  private readonly host: SettingsHost;

  constructor(app: App, plugin: Plugin, host: SettingsHost = plugin as Plugin & SettingsHost) {
    super(app, plugin);
    this.host = host;
    // Der Platzhalter des Commit-Ordners hängt vom Stände-Ordner ab: beim erneuten Zeigen die Definitionen neu lesen.
    this.uninstallRefresh = installUpdateOnShow(this);
  }

  /** Beim Entladen den Haken wieder lösen. */
  dispose(): void { this.uninstallRefresh(); }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const help = helpSettingDefinition({
      ...githubHelpUrls("diachronic"),
      texts: { name: t("set.help.name"), desc: t("set.help.desc"), openDocs: t("set.help.openDocs"), reportIssue: t("set.help.reportIssue") },
    });
    const items = [
      { name: t("set.authorName"), desc: t("set.authorNameDesc"), control: { type: "text", key: "authorName", placeholder: t("set.authorNamePlaceholder") } },
      { name: t("set.standFolder"), desc: t("set.standFolderDesc"), control: { type: "folder", key: "standFolder", placeholder: DEFAULT_SETTINGS.standFolder } },
      { name: t("set.commitFolder"), desc: t("set.commitFolderDesc"), control: { type: "folder", key: "commitFolder", placeholder: commitFolderOf(this.host.settings.standFolder, "") } },
      { name: t("set.hideStandFolder"), desc: t("set.hideStandFolderDesc"), control: { type: "toggle", key: "hideStandFolder" } },
      { name: t("set.colorByAuthor"), desc: t("set.colorByAuthorDesc"), control: { type: "toggle", key: "colorByAuthor" } },
    ];
    return [help, ...(items as unknown as SettingDefinitionItem[])];
  }

  getControlValue(key: string): string | boolean | undefined {
    const s = this.host.settings;
    switch (key) {
      case "authorName": return s.authorName;
      case "standFolder": return s.standFolder;
      case "commitFolder": return s.commitFolder;
      case "hideStandFolder": return s.hideStandFolder;
      case "colorByAuthor": return s.colorByAuthor;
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
      default: return Promise.resolve();
    }
    return this.host.saveSettings();
  }
}
