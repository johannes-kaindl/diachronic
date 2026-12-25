// vendored from obsidian-kit@0.171.0, src/apps/diachronic/obsidian/pdf-export.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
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

export const MIME_PDF = "application/pdf";

/** Das PDF zum Notiztext, noch nicht geschrieben; `dropped`: Zeichen, die die Schrift des PDFs nicht kennt. */
export function buildPdf(deps: CommandDeps, doc: ActiveDoc, text: string, mode: PdfMode): { ok: true; bytes: Uint8Array; baseName: string; dropped: number } | { ok: false; message: string } {
  const meta = readDocMeta(text);
  if (!meta) return { ok: false, message: t("review.notTracked") };
  const name = doc.file.basename;
  const head = mode === "redline" ? { name, meta, date: deps.now().toLocaleDateString(undefined, { dateStyle: "short" }) } : null;
  const built = pdfBlocks(text, mode, head);
  if (!built.ok) return { ok: false, message: refusal(built.reason) };
  return { ok: true, bytes: renderPdf(built.blocks, DEFAULT_OPTIONS), baseName: t(mode === "redline" ? "pdf.fileRedline" : "pdf.fileClean", name), dropped: countDroppedChars(built.blocks) };
}

export async function exportPdf(deps: CommandDeps, doc: ActiveDoc, mode: PdfMode): Promise<void> {
  try {
    const pdf = buildPdf(deps, doc, await readText(deps, doc), mode);
    if (!pdf.ok) { new Notice(pdf.message); return; }
    const out = await writeExportOutput(deps.app, pdf.bytes, {
      destination: "besideNote", baseName: pdf.baseName, extension: ".pdf", mime: MIME_PDF,
      noteDir: doc.file.parent?.path ?? "", customFolder: "", attachmentPath: "", ifExists: "number",
    });
    if (!out.ok) { new Notice(t("notice.pdfFailed", out.message)); return; }
    if (out.destination === "share") return;
    new Notice(t("notice.pdfSaved", out.path));
    if (pdf.dropped > 0) new Notice(t("notice.pdfDropped", pdf.dropped));
    // Die Datei liegt im Vault; scheitert das Öffnen oder Teilen, sagt das die Meldung, und die Datei bleibt.
    await openOrShareFile(deps.app, out.path, MIME_PDF);
  } catch (e) {
    new Notice(t("notice.pdfFailed", errorMessage(e)));
  }
}
