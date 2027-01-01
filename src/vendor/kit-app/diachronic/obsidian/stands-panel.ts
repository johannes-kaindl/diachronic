// vendored from obsidian-kit@0.178.0, src/apps/diachronic/obsidian/stands-panel.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Notice, parseYaml } from "obsidian";
import type { StoredStand } from "../../../kit/version-chain";
import { reconstruct } from "../../../kit/version-chain";
import type { HubPanel } from "../../../kit-obsidian/hub";
import type { RedlineSegment } from "../../../kit-obsidian/redline";
import { runReported } from "../../../kit-obsidian/run-reported";
import { errorMessage } from "../../../kit/error-message";
import { buildVersionList, type VersionListItem } from "../../../kit-obsidian/version-list";
import { resolveAll, stripComments } from "../../../kit/critic-markup";
import { diffWords, wordDiffSegments } from "../../../kit/word-diff";
import { splitDoc } from "../core/meta-zone";
import { t } from "../../../kit/i18n";
import { quietDocHead, readDocMeta } from "../core/doc-meta";
import { standInfo } from "../core/stand-plan";
import { sameNoteText } from "../../../kit/note-edit";
import { refusal, authorOrNotice, holdIncoming, incomingMissing, readText, reportStandProblems, saveStandCommand, type CommandDeps } from "./commands";
import { drawPluginStands, loadPluginStands } from "./plugin-stands";
import { writeDoc } from "./editor-io";
import { splitFileName } from "../../../kit/rel-path";

/** Der lesbare Text eines Standes für den Vergleich: ohne Frontmatter und Metadaten-Block, Vorschläge als angenommen gelesen, ohne Kommentare. Ein Block, der sich nicht lesen lässt, fällt auf den ganzen Text zurück (vergleichen schadet nie). */
export function readableText(text: string): string {
  const s = splitDoc(text);
  return s.ok ? stripComments(resolveAll(s.parts.body, "accept")) : text;
}

/** Die Segmente eines Wort-Diffs zwischen zwei Texten, mit dem Hinweis, ob er ungenau ist (sehr lange Texte). */
export function diffSegments(from: string, to: string): { segments: RedlineSegment[]; exact: boolean } {
  const d = diffWords(from, to);
  return { segments: wordDiffSegments(from, to, d.changes).map((s) => ({ kind: s.kind, text: s.text })), exact: d.exact };
}

/** Der Wort-Diff zweier Stand- oder Notiztexte, wie ihn der Vergleich zeigt: beide Seiten lesbar gemacht. */
export function compareTexts(from: string, to: string): { segments: RedlineSegment[]; exact: boolean } {
  return diffSegments(readableText(from), readableText(to));
}

/** Die Stände, der jüngste zuerst: die Reihenfolge der Liste. */
export function newestFirst(chain: readonly StoredStand[]): StoredStand[] {
  return [...chain].sort((a, b) => (a.meta.time < b.meta.time ? 1 : a.meta.time > b.meta.time ? -1 : 0));
}

/** Zwei Stände in der Reihenfolge, in der sie verglichen werden: der ältere zuerst. */
export function olderFirst(chain: readonly StoredStand[], idA: string, idB: string): [string, string] {
  const time = (id: string): string => chain.find((s) => s.meta.id === id)?.meta.time ?? "";
  return time(idA) <= time(idB) ? [idA, idB] : [idB, idA];
}

/** Tab „Stände“: die Stände der aktiven Notiz, gruppiert nach Runde; vergleichen und wiederherstellen. */
export class StandsPanel implements HubPanel<"stands"> {
  readonly id = "stands" as const;
  readonly icon = "history";
  get label(): string { return t("tab.stands"); }

  private root: HTMLElement | null = null;
  private seq = 0;
  private selected: string | null = null;
  private picking = false;

  constructor(private readonly deps: CommandDeps) {}

  mount(container: HTMLElement): void {
    this.root = container.createDiv({ cls: "diachronic-stands" });
  }

  onShow(): Promise<void> { return this.refresh(); }
  onFileOpen(): void { this.selected = null; this.picking = false; void this.refresh(); }
  destroy(): void { this.seq++; }

  /** Leerzustand; `buttons` sind die Auswege, damit niemand dafür die Befehlspalette braucht (UI-STANDARD §1). */
  private empty(text: string, ...buttons: { cls: string; label: string; run: () => Promise<void> }[]): void {
    if (!this.root) return;
    this.root.empty();
    const box = this.root.createDiv({ cls: "diachronic-empty pane-empty" });
    if (buttons.length === 0) { box.textContent = text; return; }
    box.createDiv({ text });
    for (const b of buttons) box.createEl("button", { cls: b.cls, text: b.label, attr: { type: "button" } }).addEventListener("click", () => { runReported(() => b.run().finally(() => this.refresh())); });
  }

  /** Erst die eigenen Stände der Notiz, darunter, was Plugins vor ihren Änderungen an der Datei gesichert haben (`plugin-stands`, nur lesend). */
  async refresh(): Promise<void> {
    const token = ++this.seq;
    if (!this.root) return;
    const doc = this.deps.doc();
    // Ohne Markdown-Notiz zählt die aktive Datei: Plugins sichern auch andere Dateien (etwa SVG).
    const path = doc?.file.path ?? this.deps.app.workspace.getActiveFile()?.path ?? null;
    const plugins = path === null ? null : await loadPluginStands(this.deps, path);
    if (token !== this.seq) return;
    await this.own(token, doc);
    if (token !== this.seq || !this.root || path === null || plugins === null) return;
    drawPluginStands(this.root, this.deps, path, plugins, () => { void this.refresh(); });
  }

  private async own(token: number, doc: ReturnType<CommandDeps["doc"]>): Promise<void> {
    if (!this.root) return;
    if (!doc) { this.empty(t("review.noNote")); return; }
    let text: string;
    // Die Notiz lädt oder sichert noch: der Satz steht im Tab, bis das nächste Ereignis ihn neu zeichnet.
    try { text = await readText(this.deps, doc); } catch (error) { if (token === this.seq) this.empty(errorMessage(error)); return; }
    const meta = readDocMeta(text);
    const hold = { cls: "diachronic-stands-hold", label: t("cmd.holdIncoming"), run: () => holdIncoming(this.deps, doc) };
    if (!meta) { this.empty(t("stands.notTracked"), hold); return; }
    const missing = await incomingMissing(this.deps.stands, meta);
    if (token !== this.seq || !this.root) return;
    const chain = await this.deps.stands.load(meta.id);
    if (token !== this.seq || !this.root) return;
    reportStandProblems(this.deps.stands);
    const save = { cls: "diachronic-stands-save", label: t("stands.save"), run: () => saveStandCommand(this.deps, doc) };
    if (chain.length === 0) { this.empty(t("stands.empty"), save, ...(missing ? [hold] : [])); return; }

    const sorted = newestFirst(chain);
    const items: VersionListItem[] = sorted.map((s) => {
      const round = standInfo(s.meta.id)?.round;
      return {
        label: s.meta.name ?? s.meta.id,
        meta: `${s.meta.author} · ${this.deps.when(s.meta.time)}`,
        group: round !== undefined ? t("stands.round", round) : t("stands.other"),
      };
    });
    this.root.empty();
    const actions = this.root.createDiv({ cls: "diachronic-actions" });
    for (const b of [save, ...(missing ? [hold] : [])]) {
      actions.createEl("button", { cls: b.cls, text: b.label, attr: { type: "button" } }).addEventListener("click", () => { runReported(() => b.run().finally(() => this.refresh())); });
    }
    if (this.deps.stands.altered > 0) {
      const names = this.deps.stands.alteredFiles.map((p) => splitFileName(p).stem);
      this.root.createDiv({ cls: "diachronic-stands-hint mod-warning", text: t("stands.altered", this.deps.stands.altered, names.join(", ")) });
    }
    this.root.createDiv({ cls: "diachronic-stands-hint", text: t(this.picking ? "stands.pickSecond" : "stands.pickFirst") });
    buildVersionList(this.root, {
      mode: "action", items, minItems: 1,
      onSelect: (i) => { const s = sorted[i]; if (s) runReported(() => this.choose(s, chain)); },
    });
    if (this.selected !== null) this.actionBar(sorted, chain, doc);
  }

  private async choose(stand: StoredStand, chain: readonly StoredStand[]): Promise<void> {
    if (this.picking && this.selected !== null && this.selected !== stand.meta.id) {
      const first = this.selected;
      this.picking = false;
      this.compare(chain, first, stand.meta.id);
      await this.refresh();
      return;
    }
    this.selected = stand.meta.id;
    this.picking = false;
    await this.refresh();
  }

  private actionBar(sorted: readonly StoredStand[], chain: readonly StoredStand[], doc: NonNullable<ReturnType<CommandDeps["doc"]>>): void {
    const selected = sorted.find((s) => s.meta.id === this.selected);
    if (!selected || !this.root) return;
    const bar = this.root.createDiv({ cls: "diachronic-stands-bar" });
    bar.createDiv({ cls: "diachronic-stands-selected", text: t("stands.selected", selected.meta.name ?? selected.meta.id) });
    const button = (cls: string, label: string, run: () => void | Promise<void>): void => {
      bar.createEl("button", { cls, text: label, attr: { type: "button" } }).addEventListener("click", () => { runReported(run); });
    };
    button("", t("stands.compareCurrent"), () => this.compareWithCurrent(chain, selected.meta.id, doc));
    button("", t("stands.compareOther"), async () => { this.picking = true; await this.refresh(); });
    button("mod-warning", t("stands.restore"), () => this.restore(chain, selected.meta.id, doc));
  }

  private text(chain: readonly StoredStand[], id: string): string | null {
    const r = reconstruct(chain, id);
    if (r.ok) return r.text;
    new Notice(t(`stands.broken.${r.reason}`, r.at));
    return null;
  }

  private show(title: string, from: string, to: string): void {
    const d = compareTexts(from, to);
    this.deps.ui.showDiff({ title, segments: d.segments, labels: { del: t("review.kind.deletion"), ins: t("review.kind.insertion") }, ...(d.exact ? {} : { note: t("diff.approximate") }) });
  }

  private async compareWithCurrent(chain: readonly StoredStand[], id: string, doc: NonNullable<ReturnType<CommandDeps["doc"]>>): Promise<void> {
    const old = this.text(chain, id);
    if (old === null) return;
    const name = chain.find((s) => s.meta.id === id)?.meta.name ?? id;
    this.show(t("diff.titleCurrent", name), old, await readText(this.deps, doc));
  }

  private compare(chain: readonly StoredStand[], idA: string, idB: string): void {
    const a = this.text(chain, idA);
    const b = this.text(chain, idB);
    if (a === null || b === null) return;
    const [first, second] = olderFirst(chain, idA, idB);
    const name = (id: string): string => chain.find((s) => s.meta.id === id)?.meta.name ?? id;
    this.show(t("diff.titleTwo", name(first), name(second)), first === idA ? a : b, first === idA ? b : a);
  }

  /** Wiederherstellen: erst die Bestätigung, dann der jetzige Text als Stand, dann schreiben (Spec § 10.6). Nie destruktiv. */
  private async restore(chain: readonly StoredStand[], id: string, doc: NonNullable<ReturnType<CommandDeps["doc"]>>): Promise<void> {
    const author = authorOrNotice(this.deps);
    if (author === null) return;
    const old = this.text(chain, id);
    if (old === null) return;
    const name = chain.find((s) => s.meta.id === id)?.meta.name ?? id;
    const ok = await this.deps.ui.confirm({ title: t("restore.title"), message: [t("restore.message", name), t("restore.hint")], confirmLabel: t("stands.restore"), cancelLabel: t("comment.cancel"), warning: true });
    if (!ok) return;
    const current = await readText(this.deps, doc);
    const meta = readDocMeta(current);
    if (!meta) return;
    await this.deps.stands.add(meta.id, current, { note: doc.file.path, reason: "manual", author, round: meta.round, version: meta.version, custom: t("stand.beforeRestore") });
    // Der Stand hält `current`: nur dieser Text darf verschwinden, nicht, was seitdem getippt wurde.
    const out = await writeDoc(this.deps.app, doc, (text) => (sameNoteText(text, current) ? { ok: true, text: quietDocHead(old, parseYaml) } : { ok: false, reason: "stale" }));
    if (!out.ok) { new Notice(refusal(out)); return; }
    // Wer einen Eingang oder einen markierten Stand zurückholt, setzt damit auch die Basis zurück: der Stand wird noch einmal als der jüngste seiner Art gespeichert (sonst gälte ein späterer „markiert“-Stand von vor der Wiederherstellung als Basis).
    const info = standInfo(id);
    if (info && (info.reason === "incoming" || info.reason === "marked")) {
      await this.deps.stands.add(meta.id, old, { note: doc.file.path, reason: info.reason, author, round: info.round, version: readDocMeta(old)?.version ?? null });
    }
    await this.refresh();
  }
}
