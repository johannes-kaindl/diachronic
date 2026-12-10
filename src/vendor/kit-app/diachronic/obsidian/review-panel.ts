// vendored from obsidian-kit@0.145.0, src/apps/diachronic/obsidian/review-panel.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Tab „Prüfen“: der Kit-Baustein `critic-review-panel` (seit Welle 42, K-C; hier entstanden) mit Diachronics Ablage, Ständen, Dialogen und Texten.
import { CriticReviewPanel, noteReviewSource, type CriticReviewPanelOptions, type CriticReviewSource } from "../../../kit-obsidian/critic-review-panel";
import { resolveCriticReviewStrings, type CriticReviewStrings } from "../../../kit-obsidian/critic-review-strings";
import type { ReviewListStrings } from "../../../kit-obsidian/review-list";
import { t } from "../../../kit/i18n";
import { readDocMeta } from "../core/doc-meta";
import { authorSlotOf, diachronicReview } from "../core/review";
import { authorOrNotice, holdIncoming, refusal, type CommandDeps } from "./commands";
import type { ActiveDoc } from "./editor-io";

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

/** Tab „Prüfen“: eine Karte je Änderung und je Kommentarfaden der aktiven Notiz. */
export class ReviewPanel extends CriticReviewPanel<"review"> {
  constructor(deps: CommandDeps) { super(panelOptions(deps)); }
}
