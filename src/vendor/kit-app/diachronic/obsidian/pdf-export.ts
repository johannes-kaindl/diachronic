// vendored from obsidian-kit@0.164.4, src/apps/diachronic/obsidian/pdf-export.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// „Redline-PDF“ und „Saubere Fassung als PDF“ (Spec § 13). Die Notiz wird nur gelesen; die PDF-Datei entsteht neben ihr unter einem freien Namen.
import { Notice } from "obsidian";
import { countDroppedChars } from "../../../kit/pdf/dropped-chars";
import { renderPdf } from "../../../kit/pdf";
import { DEFAULT_OPTIONS } from "../../../kit/pdf/options";
import { writeExportOutput } from "../../../kit-obsidian/export-output";
import { openOrShareFile } from "../../../kit-obsidian/share-export";
import { errorMessage } from "../../../kit/error-message";
import { t } from "../../../kit/i18n";
import { readDocMeta } from "../core/doc-meta";
import { pdfBlocks, type PdfMode } from "../core/redline-pdf";
import { readText, refusal, type CommandDeps } from "./commands";
import type { ActiveDoc } from "./editor-io";

const MIME_PDF = "application/pdf";

export async function exportPdf(deps: CommandDeps, doc: ActiveDoc, mode: PdfMode): Promise<void> {
  try {
    const text = await readText(deps, doc);
    const meta = readDocMeta(text);
    if (!meta) { new Notice(t("review.notTracked")); return; }
    const name = doc.file.basename;
    const head = mode === "redline" ? { name, meta, date: deps.now().toLocaleDateString(undefined, { dateStyle: "short" }) } : null;
    const built = pdfBlocks(text, mode, head);
    if (!built.ok) { new Notice(refusal(built.reason)); return; }
    const out = await writeExportOutput(deps.app, renderPdf(built.blocks, DEFAULT_OPTIONS), {
      destination: "besideNote", baseName: t(mode === "redline" ? "pdf.fileRedline" : "pdf.fileClean", name), extension: ".pdf", mime: MIME_PDF,
      noteDir: doc.file.parent?.path ?? "", customFolder: "", attachmentPath: "", ifExists: "number",
    });
    if (!out.ok) { new Notice(t("notice.pdfFailed", out.message)); return; }
    if (out.destination === "share") return;
    new Notice(t("notice.pdfSaved", out.path));
    const dropped = countDroppedChars(built.blocks);
    if (dropped > 0) new Notice(t("notice.pdfDropped", dropped));
    // Die Datei liegt im Vault; scheitert das Öffnen oder Teilen, sagt das die Meldung, und die Datei bleibt.
    await openOrShareFile(deps.app, out.path, MIME_PDF);
  } catch (e) {
    new Notice(t("notice.pdfFailed", errorMessage(e)));
  }
}
