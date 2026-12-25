// vendored from obsidian-kit@0.171.0, src/apps/diachronic/obsidian/review-panel.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Tab „Prüfen“: der Kit-Baustein `critic-review-panel` (seit Welle 42, K-C; hier entstanden) mit Diachronics Ablage, Ständen, Dialogen und Texten.
import { Notice } from "obsidian";
import { errorMessage } from "../../../kit/error-message";
import { CriticReviewPanel, noteReviewSource, type CriticReviewPanelOptions, type CriticReviewSource } from "../../../kit-obsidian/critic-review-panel";
import { resolveCriticReviewStrings, type CriticReviewStrings } from "../../../kit-obsidian/critic-review-strings";
import type { ReviewListStrings } from "../../../kit-obsidian/review-list";
import { t } from "../../../kit/i18n";
import { readDocMeta } from "../core/doc-meta";
import { authorSlotOf, diachronicReview } from "../core/review";
import { authorOrNotice, commentSelection, holdIncoming, markChangesCommand, readText, refusal, releaseCommand, saveStandCommand, type CommandDeps } from "./commands";
import { findNotesById, handleArrival, sendBack } from "./exchange-io";
import type { ActiveDoc } from "./editor-io";
import { exportPdf } from "./pdf-export";

const CONTEXT_RADIUS = 40;

export function reviewListStrings(): ReviewListStrings {
  return {
    accept: t("review.accept"), reject: t("review.reject"), comment: t("review.comment"), reply: t("review.reply"),
    resolve: t("review.resolve"), reopen: t("review.reopen"), acceptAll: t("review.acceptAll"), rejectAll: t("review.rejectAll"),
    openCount: (n) => t(n === 1 ? "review.openOne" : "review.openMany", n),
    empty: t("review.empty"), stale: t("review.stale"), orphan: t("review.orphan"),
    kind: { insertion: t("review.kind.insertion"), deletion: t("review.kind.deletion"), substitution: t("review.kind.substitution") },
  };
}

function panelStrings(): CriticReviewStrings {
  return resolveCriticReviewStrings({
    title: t("tab.review"),
    list: reviewListStrings(),
    noNote: t("review.noNote"),
    unknownAuthor: t("review.unknownAuthor"),
    jumpNeedsEditing: t("notice.jumpNeedsEditing"),
    refusal: {
      stale: refusal("stale"), "not-found": refusal("not-found"), terminator: refusal("terminator"), "in-code": refusal("in-code"),
      "zone-broken": refusal("zone-broken"), "zone-unreadable": refusal("zone-unreadable"), "bulk-stale": refusal("stale"),
    },
  });
}

/** Die Notiz als Quelle des Kit-Panels (`noteReviewSource`: offener Quell-Editor, sonst `vault.process` mit einem Kit-Stand davor), samt der Notiz für den Ausweg „Als Eingang festhalten“. */
interface DocSource extends CriticReviewSource { doc: ActiveDoc }

function docSource(deps: CommandDeps, doc: ActiveDoc): DocSource {
  return { ...noteReviewSource(deps.app, doc.file, { pluginId: deps.pluginId }), doc };
}

function panelOptions(deps: CommandDeps): CriticReviewPanelOptions<"review"> {
  return {
    id: "review",
    label: () => t("tab.review"),
    review: diachronicReview,
    strings: panelStrings,
    source: () => { const doc = deps.doc(); return doc ? docSource(deps, doc) : null; },
    cls: { root: "diachronic-review", empty: "diachronic-empty" },
    radius: CONTEXT_RADIUS,
    // Eine Notiz ohne Diachronic-Kennung wird nicht geprüft, sondern zum Halten angeboten.
    gate: (text, source) => (readDocMeta(text) ? null : { message: t("review.notTracked"), action: { label: t("cmd.holdIncoming"), run: () => holdIncoming(deps, (source as DocSource).doc) } }),
    round: (text) => readDocMeta(text)?.round ?? 1,
    when: (iso) => deps.when(iso),
    now: () => deps.now(),
    newId: () => deps.newId(),
    colorByAuthor: () => deps.settings().colorByAuthor,
    slots: (text) => { const meta = readDocMeta(text); return (author) => authorSlotOf(author, meta); },
    author: () => authorOrNotice(deps),
    askComment: (kind) => deps.ui.askComment({ title: t(kind === "reply" ? "comment.replyTitle" : "comment.title"), placeholder: t("comment.placeholder"), send: t("comment.send"), cancel: t("comment.cancel") }),
    confirmBulk: (decision) => deps.ui.confirm({
      title: t(decision === "accept" ? "bulk.acceptTitle" : "bulk.rejectTitle"),
      message: [t(decision === "accept" ? "bulk.acceptMessage" : "bulk.rejectMessage"), t("bulk.standHint")],
      confirmLabel: t(decision === "accept" ? "review.acceptAll" : "review.rejectAll"),
      cancelLabel: t("comment.cancel"),
      warning: true,
    }),
    beforeBulk: async (source, text, author) => {
      const meta = readDocMeta(text);
      if (!meta) return false;
      await deps.stands.add(meta.id, text, { note: source.path, reason: "before-bulk", author, round: meta.round, version: meta.version });
      return true;
    },
  };
}

interface Action { label: string; needsTracked: boolean; run: (doc: ActiveDoc) => Promise<void> }

/** Die Befehle zur aktiven Notiz als Knöpfe über den Karten (UI-STANDARD §1: alles auch ohne Befehlspalette erreichbar). Annehmen und Ablehnen tragen die Karten, Liste und Vergleich der Stände der Tab „Stände“. */
function actions(deps: CommandDeps): Action[] {
  return [
    { label: "cmd.markChanges", needsTracked: true, run: (doc) => markChangesCommand(deps, doc) },
    { label: "cmd.comment", needsTracked: true, run: (doc) => commentSelection(deps, doc) },
    ...(deps.correct ? [{ label: "cmd.aiCorrect", needsTracked: true, run: (doc: ActiveDoc) => deps.correct!(doc) }] : []),
    ...(deps.openPage ? [{ label: "cmd.reviewPage", needsTracked: true, run: (doc: ActiveDoc) => { deps.openPage!(doc); return Promise.resolve(); } }] : []),
    { label: "cmd.send", needsTracked: true, run: (doc) => sendBack(deps, doc) },
    { label: "cmd.release", needsTracked: true, run: (doc) => releaseCommand(deps, doc) },
    { label: "cmd.takeOver", needsTracked: false, run: (doc) => {
      // Am Original geklickt, wäre die neuere Kopie sonst das Ziel und das Original ginge in den Papierkorb: übernommen wird immer die jüngere Datei.
      const meta = readDocMeta(doc.editor?.getValue() ?? "");
      const others = meta ? findNotesById(deps, meta.id, doc.file) : [];
      if (others.length > 1) { new Notice(t("arrive.several", doc.file.basename, others.map((f) => f.path).join(", "))); return Promise.resolve(); }
      const other = others[0];
      return handleArrival(deps, other && other.stat.ctime > doc.file.stat.ctime ? other : doc.file, true);
    } },
    { label: "cmd.saveStand", needsTracked: true, run: (doc) => saveStandCommand(deps, doc) },
    { label: "cmd.redlinePdf", needsTracked: true, run: (doc) => exportPdf(deps, doc, "redline") },
    { label: "cmd.cleanPdf", needsTracked: true, run: (doc) => exportPdf(deps, doc, "clean") },
  ];
}

/** Tab „Prüfen“: eine Karte je Änderung und je Kommentarfaden der aktiven Notiz, darüber die Befehle zur Notiz. */
export class ReviewPanel extends CriticReviewPanel<"review"> {
  private bar: HTMLElement | null = null;
  private buttons: { action: Action; el: HTMLButtonElement }[] = [];
  private barSeq = 0;
  private busy = false;

  constructor(private readonly deps: CommandDeps) { super(panelOptions(deps)); }

  override mount(container: HTMLElement): void {
    this.bar = container.createDiv({ cls: "diachronic-actions" });
    this.bar.hidden = true;
    this.buttons = actions(this.deps).map((action) => {
      const el = this.bar!.createEl("button", { text: t(action.label), attr: { type: "button" } });
      // Der Klick nimmt dem Editor den Fokus; die Auswahl bleibt dabei erhalten (CodeMirror behält sie).
      el.addEventListener("click", () => { void this.press(action); });
      return { action, el };
    });
    super.mount(container);
  }

  /** Ein Befehl zur Zeit: während er läuft, sind die Knöpfe gesperrt, sonst zählt ein Doppelklick die Runde zweimal hoch. */
  private async press(action: Action): Promise<void> {
    const doc = this.deps.doc();
    if (!doc || this.busy) return;
    this.setBusy(true);
    try {
      await action.run(doc);
    } catch (e) {
      new Notice(errorMessage(e));
    } finally {
      this.setBusy(false);
      await this.refresh();
    }
  }

  private setBusy(on: boolean): void {
    this.busy = on;
    for (const { el } of this.buttons) el.disabled = on;
  }

  override async refresh(): Promise<void> {
    await Promise.all([super.refresh(), this.updateBar()]);
  }

  private async updateBar(): Promise<void> {
    const token = ++this.barSeq;
    const doc = this.deps.doc();
    let tracked = false;
    if (doc) {
      try { tracked = readDocMeta(await readText(this.deps, doc)) !== null; } catch { /* die Karten zeigen den Lesefehler */ }
    }
    if (token !== this.barSeq || !this.bar) return;
    this.bar.hidden = !doc;
    for (const { action, el } of this.buttons) el.hidden = action.needsTracked && !tracked;
  }
}
