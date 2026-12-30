// vendored from obsidian-kit@0.172.0, src/apps/diachronic/obsidian/correct.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der Befehl „KI-Korrektur“: den Text der geführten Notiz an den gewählten Endpunkt schicken und die Antwort als Vorschläge mit dem Autor „KI“ in die Notiz schreiben.
import { errorMessage } from "../../../kit/error-message";
import { Notice } from "obsidian";
import { sameNoteText } from "../../../kit/note-edit";
import { actionNotice } from "../../../kit-obsidian/action-notice";
import { askFor, LlmAskError } from "../../../kit-obsidian/llm-ask";
import type { LlmConnection } from "../../../kit-obsidian/llm-connection";
import { transportErrorSentence } from "../../../kit-obsidian/transport-error-texts";
import { getLang, t } from "../../../kit/i18n";
import { CORRECTION_MAX_CHARS, CORRECTION_PROMPT, correctionAnswer } from "../core/correction";
import { readDocMeta } from "../core/doc-meta";
import { markRound, rejectedIn } from "../core/marking";
import { joinDoc, splitDoc } from "../core/meta-zone";
import { diachronicReview } from "../core/review";
import { markedStand, readText, refusal, type CommandDeps } from "./commands";
import { writeDoc, type ActiveDoc } from "./editor-io";
import { unmarkedState } from "./exchange-io";

export interface Correction {
  run(doc: ActiveDoc): Promise<void>;
  /** Beim Entladen: eine laufende Anfrage abbrechen, nichts wird mehr geschrieben. */
  cancel(): void;
}

export function createCorrection(deps: CommandDeps, llm: () => Pick<LlmConnection, "complete">): Correction {
  let running: AbortController | null = null;

  async function correct(doc: ActiveDoc, signal: AbortSignal): Promise<string> {
    const text = await readText(deps, doc);
    const meta = readDocMeta(text);
    if (!meta) return t("review.notTracked");
    const split = splitDoc(text);
    if (!split.ok) return refusal(split.reason);
    const model = diachronicReview.readReview(text);
    if ("error" in model) return refusal(model.error);
    // Offene Änderungen gingen sonst an das Modell und lägen ineinander; unmarkierte würden im neuen Stand „markiert“ verschwinden.
    if (model.marks.length > 0) return t("ai.openChanges");
    const state = await unmarkedState(deps, text, meta);
    if (state !== "clean") return t(state === "unmarked" ? "ai.unmarked" : "ai.noBase");
    const body = split.parts.body;
    if (body.trim() === "") return t("ai.nothingToCorrect");
    if (body.length > CORRECTION_MAX_CHARS) return t("ai.tooLong", CORRECTION_MAX_CHARS);

    const reply = await askFor(llm(), { signal, truncated: "error", empty: "error", normalizeChars: false })([
      { role: "system", content: CORRECTION_PROMPT },
      { role: "user", content: body },
    ]);
    if (signal.aborted) return t("ai.cancelled");
    const checked = correctionAnswer(body, reply.content);
    if (!checked.ok) return t(`ai.refused.${checked.reason}`);
    if (checked.text === body) return t("ai.noCorrections");

    // Die Person kann während der Anfrage weitergeschrieben haben: geschrieben wird nur über genau dem gesendeten Stand.
    if (!sameNoteText(await readText(deps, doc), text)) return t("ai.changedMeanwhile");
    const author = t("ai.author");
    // Ohne Editor gibt es kein Rückgängig: erst der Stand, dann schreiben.
    await deps.stands.add(meta.id, text, { note: doc.file.path, reason: "manual", author, round: meta.round, version: meta.version, custom: t("ai.standBefore") });
    let written = "";
    let count = 0;
    let nothing = false;
    const out = await writeDoc(deps.app, doc, (current) => {
      if (!sameNoteText(current, text)) return { ok: false, reason: "stale" };
      const r = markRound({
        text: joinDoc({ ...split.parts, body: checked.text }), baseBody: body, author, time: deps.now().toISOString(), round: meta.round, newId: deps.newId,
        rejected: rejectedIn(split.parts.entries, meta.round),
      });
      if (!r.ok) { nothing = r.reason === "nothing-changed"; return { ok: false, reason: r.reason }; }
      written = r.text;
      count = r.added.length;
      return { ok: true, text: r.text };
    });
    if (!out.ok) return nothing ? t("ai.noCorrections") : refusal(out);
    await deps.stands.add(meta.id, written, markedStand(doc.file.path, author, meta));
    return t("ai.done", count);
  }

  return {
    async run(doc) {
      if (running) { new Notice(t("ai.alreadyRunning")); return; }
      const controller = new AbortController();
      running = controller;
      const progress = actionNotice(t("ai.running"), [{ label: t("comment.cancel"), run: () => { controller.abort(); } }]);
      try {
        new Notice(await correct(doc, controller.signal));
      } catch (e) {
        const failed = e instanceof LlmAskError ? e : null;
        new Notice(failed?.kind === "aborted" ? t("ai.cancelled") : t("ai.failed", failed ? transportErrorSentence(failed.detail, getLang()) ?? (failed.detail || failed.kind) : errorMessage(e)));
      } finally {
        progress.hide();
        running = null;
      }
    },
    cancel() { running?.abort(); },
  };
}
