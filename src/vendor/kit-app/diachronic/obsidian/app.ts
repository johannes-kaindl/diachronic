// vendored from obsidian-kit@0.172.0, src/apps/diachronic/obsidian/app.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Diachronic — der Ablauf (Welle 42, gehoben aus diachronic@0.4.0 `src/main.ts`): Einstellungen, Stände, Ansicht, Befehle, CLI, Editor-Erweiterung und Einstellungs-Tab. Die Logik lebt im puren Kern (`../core/`).
// Unterschied zum Träger, mit Grund: die Sprache setzt `initPluginLanguage` (Kit) in `mountDiachronic`, mit derselben Reihenfolge (Obsidian-Sprache, sonst die bisherige).
import { Notice, TFile, debounce, editorInfoField, editorLivePreviewField, type Editor, type Plugin, type WorkspaceLeaf } from "obsidian";
import { EditorView } from "@codemirror/view";
import "../strings";
import { commitFolderOf } from "../core/commit-note";
import { readDocMeta } from "../core/doc-meta";
import { splitDoc, zoneSummary, ZONE_MARKERS } from "../core/meta-zone";
import { authorSlotOf } from "../core/review";
import { DEFAULT_SETTINGS, loadSettings, loadSettingsReport, type DiachronicSettings } from "../core/settings";
import { offerExclusion } from "./exclusion";
import { createDiachronicStandStore, type StandStore } from "./stand-setup";
import { canCommentSelection, commentSelection, decideNext, holdIncoming, markChangesCommand, releaseCommand, saveStandCommand, type CommandDeps } from "./commands";
import { promptText } from "../../../kit-obsidian/prompt-text";
import { showDiff } from "./diff-modal";
import { cliState, diachronicCliActions } from "./cli";
import { createKodaToolProvider } from "../core/koda-tools";
import { createKodaHost } from "./koda-host";
import { activeDoc } from "./editor-io";
import { exportPdf } from "./pdf-export";
import { handleArrival, pickTarget, sendBack } from "./exchange-io";
import { DiachronicSettingTab } from "./settings";
import { DiachronicView, VIEW_TYPE } from "./view";
import { createCorrection } from "./correct";
import { decideMark } from "./decide-mark";
import { openChangeMarks } from "../../../kit/critic-review";
import { diachronicReview } from "../core/review";
import { PageReviewModal } from "./page-review";
import { createLlmConnection, type LlmConnection } from "../../../kit-obsidian/llm-connection";
import { installFolderHide, type FolderHideHandle } from "../../../kit-obsidian/folder-hide";
import { registerCliActions, type CliRegistration } from "../../../kit-obsidian/cli-actions";
import { askChoice } from "../../../kit-obsidian/choice-modal";
import { confirmAction } from "../../../kit-obsidian/confirm";
import { openPluginSettings } from "../../../kit-obsidian/plugin-settings";
import { runReported } from "../../../kit-obsidian/run-reported";
import { openSidebarView } from "../../../kit-obsidian/sidebar-view";
import { criticEditorExtension, criticRefresh } from "../../../kit-obsidian/critic-editor";
import { criticReadingPostProcessor } from "../../../kit-obsidian/critic-reading";
import { parseCritic, type CriticMark } from "../../../kit/critic-markup";
import { errorMessage } from "../../../kit/error-message";
import { getLang, t } from "../../../kit/i18n";
import type { StandNameStrings } from "../core/stand-plan";
import { followSnapshotRenames } from "../../../kit-obsidian/file-snapshot";

/** Kennung für Dokumente, Stände und Einträge: `crypto.randomUUID` ohne Bindestriche (Kleinbuchstaben und Ziffern, dateinamentauglich), wie die anderen Plugins. */
const randomId = (): string => crypto.randomUUID().replace(/-/g, "");

const standNames: StandNameStrings = {
  incoming: (n) => t("stand.incoming", n),
  outgoing: (n) => t("stand.outgoing", n),
  marked: (n) => t("stand.marked", n),
  release: (v) => t("stand.release", v),
  get beforeBulk() { return t("stand.beforeBulk"); },
  get beforeKoda() { return t("stand.beforeKoda"); },
  get manual() { return t("stand.manual"); },
};

const markKey = (kind: string, text: string, replacement: string | undefined): string => `${kind}\u0000${text}\u0000${replacement ?? ""}`;

export class DiachronicApp {
  settings: DiachronicSettings = DEFAULT_SETTINGS;
  stands!: StandStore;
  private deps: CommandDeps | undefined;
  private folderHide: FolderHideHandle | null = null;
  /** Was die Anmeldung am Obsidian-CLI ergeben hat (`./cli`); `null` vor `load()`. */
  cli: CliRegistration | null = null;
  private settingTab: DiachronicSettingTab | null = null;
  llm!: LlmConnection;
  /** Autoren-Platz je Marke der aktiven Notiz, für „Farbe je Autor“ im Editor (Anzeige, kein Vertrag). */
  private authorSlots = new Map<string, number>();

  /** Werkzeug-Anbieter nach Kit-Vertrag `tool-provider` (`plugin.api`): Koda liest, kommentiert und schlägt Überarbeitungen vor; leer, bis das Plugin geladen ist. */
  readonly api = createKodaToolProvider(createKodaHost(() => this.deps ?? null));

  constructor(private readonly plugin: Plugin) {}

  private get app(): Plugin["app"] {
    return this.plugin.app;
  }

  async load(): Promise<void> {
    const plugin = this.plugin;
    const loaded = loadSettingsReport(await plugin.loadData());
    this.settings = loaded.settings;
    if (loaded.dropped.length > 0) new Notice(t("notice.settingsDropped", loaded.dropped.join(", ")));
    const openStore = (onCommitFailed: (path: string, error: unknown) => void, onWritten?: (path: string) => void): StandStore =>
      createDiachronicStandStore(this.app, () => this.settings.standFolder, standNames, () => new Date(), randomId, () => { void this.offerExclusion(); }, {
        folder: () => commitFolderOf(this.settings.standFolder, this.settings.commitFolder),
        onFailed: onCommitFailed,
      }, onWritten);
    this.stands = openStore((_path, error) => { new Notice(t("notice.commitNoteFailed", errorMessage(error))); });
    this.deps = {
      app: this.app,
      pluginId: plugin.manifest.id,
      settings: () => this.settings,
      stands: this.stands,
      now: () => new Date(),
      newId: randomId,
      openSettings: () => { this.openSettings(); },
      when: (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }); },
      doc: () => activeDoc(this.app),
      ui: {
        confirm: (opts) => confirmAction(this.app, opts),
        askComment: (opts) => promptText(this.app, { title: opts.title, placeholder: opts.placeholder, okLabel: opts.send, cancelLabel: opts.cancel, multiline: (opts.rows ?? 5) > 1, rows: opts.rows, initial: opts.initial, allowEmpty: opts.optional === true }),
        showDiff: (opts) => { showDiff(this.app, opts); },
        // Ohne Abbrechen-Knopf: Obsidian fokussiert den ersten Knopf, Enter schickt so die Notiz wie bisher; Esc bricht ab.
        askSendForm: () => askChoice(this.app, {
          title: t("cmd.send"), message: t("send.form"),
          options: [{ value: "note", label: t("send.formNote"), cta: true }, { value: "pdf", label: t("cmd.redlinePdf") }],
        }),
        pickNote: (files, stem) => pickTarget(this.app, files, stem),
      },
    };
    const deps = this.deps;

    this.llm = createLlmConnection({
      app: this.app,
      pluginId: plugin.manifest.id,
      caller: "diachronic",
      capability: "chat",
      // Ein ausdrücklich gewählter Endpunkt wird nicht ersetzt. Bei „automatisch“ ohne Endpoint Manager nimmt die Verbindung die erste erreichbare Zeile der Liste.
      strictChoice: true,
      mode: "transform",
      maxTokens: 16384,
      lang: () => getLang(),
      getSettings: () => ({ endpoints: this.settings.llm.endpoints, choice: this.settings.llm.choice, request: this.settings.llm.request }),
      persist: (patch) => {
        if (patch.endpoints !== undefined) this.settings.llm.endpoints = patch.endpoints;
        if (patch.choice !== undefined) this.settings.llm.choice = patch.choice;
        if (patch.request !== undefined) this.settings.llm.request = patch.request;
        return this.saveSettings();
      },
    });
    const correction = createCorrection(deps, () => this.llm);
    deps.correct = (doc) => correction.run(doc);
    deps.openPage = (doc) => { new PageReviewModal(deps, doc).open(); };
    plugin.register(() => { correction.cancel(); this.llm.hideSettings(); });

    // Die Befehle am Obsidian-CLI (`diachronic:…`). Jeder Aufruf liest mit einem eigenen Store: dessen Merker für übersprungene Dateien gehört dem Aufruf.
    this.cli = registerCliActions(plugin, diachronicCliActions(deps, openStore), { state: () => cliState(this.settings) });

    const settingTab = new DiachronicSettingTab(this.app, plugin, this);
    plugin.addSettingTab(settingTab);
    this.settingTab = settingTab;
    plugin.register(() => { settingTab.dispose(); });
    // Der Ordner der Stände bleibt im Vault und wird nur im Datei-Explorer ausgeblendet.
    this.app.workspace.onLayoutReady(() => {
      this.folderHide = installFolderHide(this.app, this.settings.standFolder, this.settings.hideStandFolder, () => {});
    });
    plugin.register(() => { this.folderHide?.remove(); });

    plugin.registerView(VIEW_TYPE, (leaf: WorkspaceLeaf) => new DiachronicView(leaf, deps));
    // Die Leseansicht zeichnet dieselben Marken, ohne Knöpfe und ohne die Farbe je Autor.
    plugin.registerMarkdownPostProcessor(criticReadingPostProcessor());
    plugin.registerEditorExtension(criticEditorExtension({
      onMarkClick: (mark) => {
        const doc = this.settings.reviewView === "page" ? activeDoc(this.app) : null;
        if (doc && readDocMeta(doc.editor?.getValue() ?? "")) deps.openPage?.(doc);
        else void this.focusCard(mark);
      },
      authorSlot: (mark) => this.authorSlots.get(markKey(mark.kind, mark.text, mark.replacement)),
      colorByAuthor: () => this.settings.colorByAuthor,
      // Der Metadaten-Block steht im Live Preview als eine gedämpfte Zeile; im Quelltext-Modus bleibt er sichtbar und editierbar.
      foldZones: [{
        markers: ZONE_MARKERS,
        label: t("fold.label"),
        summary: (block) => {
          const s = zoneSummary(block);
          const last = s.latest === null ? "—" : this.dateOnly(s.latest);
          return t(s.count === 1 ? "fold.one" : "fold.many", s.count, last);
        },
      }],
      foldActive: (state) => state.field(editorLivePreviewField),
      // Prüf-Variante B: ✓/✕ im Text, nur in geführten Notizen und in der Stellung „im Text“.
      decisions: {
        active: () => this.settings.reviewView === "inline",
        changes: (text) => {
          const model = readDocMeta(text) ? diachronicReview.readReview(text) : null;
          return model && !("error" in model) ? openChangeMarks(model, text) : [];
        },
        labels: () => ({ accept: t("review.accept"), reject: t("review.reject") }),
        decide: (state, seen, decision) => {
          const file = state.field(editorInfoField, false)?.file ?? activeDoc(this.app)?.file;
          if (file) runReported(() => decideMark(deps, file, seen, decision));
        },
      },
    }));

    const withDoc = (run: (doc: NonNullable<ReturnType<typeof activeDoc>>) => Promise<void>) => (checking: boolean): boolean => {
      const doc = activeDoc(this.app);
      if (!doc) return false;
      if (!checking) runReported(() => run(doc));
      return true;
    };
    plugin.addCommand({ id: "open-view", name: t("cmd.openSidebar"), callback: () => { void this.activateView(); } });
    plugin.addCommand({ id: "hold-incoming", name: t("cmd.holdIncoming"), checkCallback: withDoc((doc) => holdIncoming(deps, doc)) });
    plugin.addCommand({ id: "save-stand", name: t("cmd.saveStand"), checkCallback: withDoc((doc) => saveStandCommand(deps, doc)) });
    plugin.addCommand({ id: "mark-changes", name: t("cmd.markChanges"), checkCallback: withDoc((doc) => markChangesCommand(deps, doc)) });
    plugin.addCommand({ id: "comment", name: t("cmd.comment"), checkCallback: withDoc((doc) => commentSelection(deps, doc)) });
    plugin.addCommand({ id: "send", name: t("cmd.send"), checkCallback: withDoc((doc) => sendBack(deps, doc)) });
    plugin.addCommand({ id: "release", name: t("cmd.release"), checkCallback: withDoc((doc) => releaseCommand(deps, doc)) });
    plugin.addCommand({ id: "ai-correct", name: t("cmd.aiCorrect"), checkCallback: withDoc((doc) => correction.run(doc)) });
    plugin.addCommand({ id: "review-page", name: t("cmd.reviewPage"), checkCallback: withDoc((doc) => { deps.openPage?.(doc); return Promise.resolve(); }) });
    plugin.addCommand({ id: "redline-pdf", name: t("cmd.redlinePdf"), checkCallback: withDoc((doc) => exportPdf(deps, doc, "redline")) });
    plugin.addCommand({ id: "clean-pdf", name: t("cmd.cleanPdf"), checkCallback: withDoc((doc) => exportPdf(deps, doc, "clean")) });
    plugin.addCommand({ id: "take-over", name: t("cmd.takeOver"), checkCallback: withDoc((doc) => handleArrival(deps, doc.file, true)) });
    plugin.addCommand({ id: "accept-next", name: t("cmd.acceptNext"), checkCallback: withDoc((doc) => decideNext(deps, doc, "accept")) });
    plugin.addCommand({ id: "reject-next", name: t("cmd.rejectNext"), checkCallback: withDoc((doc) => decideNext(deps, doc, "reject")) });

    plugin.registerEvent(this.app.workspace.on("editor-menu", (menu, editor: Editor) => {
      if (!canCommentSelection(editor)) return;
      menu.addItem((item) => item.setTitle(t("cmd.comment")).setIcon("message-square").onClick(() => {
        const doc = activeDoc(this.app);
        if (doc) runReported(() => commentSelection(deps, doc));
      }));
    }));

    // Neu angekommene Dateien (erst nach dem Laden des Vaults, sonst meldet jede Datei beim Start „create“): Übernehmen anbieten, nie automatisch.
    this.app.workspace.onLayoutReady(() => {
      plugin.registerEvent(this.app.vault.on("create", (file) => { if (file instanceof TFile) runReported(() => handleArrival(deps, file)); }));
    });

    // Die Ansicht folgt der aktiven Notiz; Änderungen am Text bauen die Liste (entprellt) neu auf.
    // Obsidians `debounce` statt code-kit `debounced`: öffentliche Host-API mit derselben Wirkung; nur Neuzeichnen, beim Entladen geht nichts verloren.
    const rebuild = debounce(() => { this.rebuildAuthors(); this.view()?.refresh(); }, 300, true);
    followSnapshotRenames(plugin);
    plugin.registerEvent(this.app.workspace.on("file-open", (file) => { this.rebuildAuthors(); this.view()?.notifyFileOpen(file?.path ?? null); }));
    plugin.registerEvent(this.app.workspace.on("active-leaf-change", () => { this.rebuildAuthors(); this.view()?.notifyFileOpen(activeDoc(this.app)?.file.path ?? null); }));
    plugin.registerEvent(this.app.vault.on("modify", (file) => { if (file.path === activeDoc(this.app)?.file.path) rebuild(); }));
    plugin.registerEvent(this.app.workspace.on("editor-change", () => { if (this.settings.colorByAuthor) rebuild(); }));
  }

  /** data.json kam von außen (Sync): derselbe Prüfweg wie beim Start, ohne zu speichern. */
  reloadSettings(data: Record<string, unknown>): void {
    const offered = this.settings.exclusionOffered;
    this.settings = loadSettings(data);
    // Merker, kein Schalter: ein älterer Stand des anderen Geräts holt das Angebot nicht zurück.
    this.settings.exclusionOffered = this.settings.exclusionOffered || offered;
    this.folderHide?.update(this.settings.standFolder, this.settings.hideStandFolder);
    this.rebuildAuthors();
    this.view()?.refresh();
    this.settingTab?.update();
  }

  async saveSettings(): Promise<void> {
    await this.plugin.saveData(this.settings);
    // Ein Wechsel der Prüfansicht muss offene Editoren erreichen.
    this.app.workspace.iterateAllLeaves?.((leaf) => {
      const cm = (leaf.view as { editor?: { cm?: unknown } }).editor?.cm;
      if (cm instanceof EditorView) cm.dispatch({ effects: criticRefresh.of(null) });
    });
    this.folderHide?.update(this.settings.standFolder, this.settings.hideStandFolder);
    this.rebuildAuthors();
  }

  /** Öffnet einen Einstellungs-Tab (Standard: den dieses Plugins; der Name fehlt noch, bevor etwas geschrieben werden kann). */
  private openSettings(tabId: string = this.plugin.manifest.id): void {
    openPluginSettings(this.app, tabId);
  }

  /** Einmalig beim ersten Anlegen des Stände-Ordners: anbieten, ihn aus Suche und Graph auszunehmen (siehe `exclusion.ts`). */
  private async offerExclusion(): Promise<void> {
    await offerExclusion({
      folder: () => this.settings.standFolder,
      offered: () => this.settings.exclusionOffered,
      markOffered: () => { this.settings.exclusionOffered = true; return this.saveSettings(); },
      confirm: (opts) => confirmAction(this.app, opts),
      openFilesAndLinks: () => { this.openSettings("file"); },
    });
  }

  private view(): DiachronicView | null {
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    return leaf && leaf.view instanceof DiachronicView ? leaf.view : null;
  }

  async activateView(): Promise<DiachronicView | null> {
    const leaf = await openSidebarView(this.app.workspace, VIEW_TYPE);
    return leaf && leaf.view instanceof DiachronicView ? leaf.view : null;
  }

  /** Klick auf eine Marke im Editor: Ansicht öffnen, Tab „Prüfen“ zeigen, die zugehörige Karte hervorheben. */
  private async focusCard(mark: CriticMark): Promise<void> {
    const view = await this.activateView();
    if (!view) return;
    view.showTab("review");
    await view.review.refresh();
    const id = view.review.idAt(mark.start);
    if (id) view.review.highlight(id);
  }

  private dateOnly(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { dateStyle: "short" });
  }

  /** Autoren-Platz je Marke der aktiven Notiz neu aufbauen und die Editoren zur Neuberechnung bewegen. */
  private rebuildAuthors(): void {
    this.authorSlots.clear();
    const doc = activeDoc(this.app);
    const text = doc?.editor?.getValue();
    if (text === undefined) return;
    const meta = readDocMeta(text);
    const split = splitDoc(text);
    if (!meta || !split.ok) return;
    // Die Einträge stehen im Metadaten-Block; ihr Zitat ist der Rohtext der Marke.
    for (const e of split.parts.entries) {
      const m = parseCritic(e.quote.exact, { skipFrontmatter: false }).marks[0];
      if (m) this.authorSlots.set(markKey(m.kind, m.text, m.replacement), authorSlotOf(e.author, meta));
    }
    const cm = (doc?.editor as unknown as { cm?: unknown } | null)?.cm;
    if (cm instanceof EditorView) cm.dispatch({ effects: criticRefresh.of(null) });
  }
}
