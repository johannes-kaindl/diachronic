// vendored from obsidian-kit@0.172.0, src/apps/diachronic/obsidian/page-review.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Prüf-Variante C: die Notiz wie im Redline-PDF, Kommentare am Rand, ✓ und ✕ an jeder Änderung. Ein Modal, damit das Plugin bei einer Ansicht bleibt (UI-STANDARD §1).
// Fremder Text erscheint nur als Text (`renderRedline`, das unsichtbare Zeichen sichtbar macht), nie als gerendertes Markdown.
import { Modal, type TFile } from "obsidian";
import { renderRedline } from "../../../kit-obsidian/redline";
import { errorMessage } from "../../../kit/error-message";
import { t } from "../../../kit/i18n";
import { pageModel, type PageRow } from "../core/page-model";
import { refusal, readText, type CommandDeps } from "./commands";
import { decideMark } from "./decide-mark";
import type { ActiveDoc } from "./editor-io";

export class PageReviewModal extends Modal {
  private busy = false;

  constructor(private readonly deps: CommandDeps, private readonly doc: ActiveDoc) {
    super(deps.app);
  }

  override onOpen(): void {
    this.modalEl.addClass("diachronic-page");
    this.titleEl.setText(t("page.title", this.doc.file.basename));
    void this.draw();
  }

  override onClose(): void { this.contentEl.empty(); }

  async draw(): Promise<void> {
    let text: string;
    try { text = await readText(this.deps, this.doc); } catch (error) { this.contentEl.empty(); this.contentEl.createDiv({ text: errorMessage(error) }); return; }
    const model = pageModel(text);
    const scroll = this.contentEl.scrollTop;
    this.contentEl.empty();
    if (!model.ok) { this.contentEl.createDiv({ text: refusal(model.reason) }); return; }
    const open = new Set(model.rows.flatMap((r) => r.parts.flatMap((p) => (p.change ? [p.change.start] : [])))).size;
    this.contentEl.createDiv({ cls: "diachronic-page-count", text: t(open === 1 ? "review.openOne" : "review.openMany", open) });
    const sheet = this.contentEl.createDiv({ cls: "diachronic-page-sheet" });
    for (const row of model.rows) this.drawRow(sheet, row, this.doc.file);
    this.contentEl.scrollTop = scroll;
  }

  private drawRow(sheet: HTMLElement, row: PageRow, file: TFile): void {
    const line = sheet.createDiv({ cls: "diachronic-page-row" });
    const text = line.createDiv({ cls: "diachronic-page-text" });
    for (const part of row.parts) {
      renderRedline(text, [{ kind: part.kind, text: part.text }], { cls: part.highlight ? "diachronic-page-run diachronic-page-highlight" : "diachronic-page-run", labels: { del: t("review.kind.deletion"), ins: t("review.kind.insertion") } });
      const change = part.change;
      if (!change || !part.last) continue;
      const buttons = text.createSpan({ cls: "diachronic-inline" });
      for (const [decision, symbol] of [["accept", "✓"], ["reject", "✕"]] as const) {
        const label = [t(`review.${decision}`), change.author].filter((s) => s !== "").join(": ");
        buttons.createEl("button", { cls: `diachronic-inline-${decision}`, text: symbol, attr: { type: "button", "aria-label": label, title: label } })
          .addEventListener("click", () => { void this.decide(file, change, decision); });
      }
    }
    const margin = line.createDiv({ cls: "diachronic-page-margin" });
    for (const note of row.notes) margin.createDiv({ cls: "diachronic-page-note", text: [note.author, note.text].filter((s) => s !== "").join(": ") });
  }

  /** Eine Entscheidung zur Zeit; danach wird neu gelesen und gezeichnet (die Stellen dahinter haben sich verschoben). */
  private async decide(file: TFile, seen: { start: number; raw: string }, decision: "accept" | "reject"): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await decideMark(this.deps, file, seen, decision);
      await this.draw();
    } finally {
      this.busy = false;
    }
  }
}
