// vendored from obsidian-kit@0.164.4, src/apps/diachronic/obsidian/decide-mark.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Eine einzelne Marke an ihrer Stelle entscheiden (Varianten B und C): derselbe Schreibweg wie die Karten, abgelehnt, wenn dort nicht mehr die gesehene Marke steht.
import { Notice, type TFile } from "obsidian";
import { noteReviewSource } from "../../../kit-obsidian/critic-review-panel";
import { diachronicReview } from "../core/review";
import type { PageChange } from "../core/page-model";
import { refusal, type CommandDeps } from "./commands";

export async function decideMark(deps: CommandDeps, file: TFile, seen: Pick<PageChange, "start" | "raw">, decision: "accept" | "reject"): Promise<boolean> {
  const out = await noteReviewSource(deps.app, file, { pluginId: deps.pluginId }).write((text) => {
    const model = diachronicReview.readReview(text);
    if ("error" in model) return { ok: false, reason: model.error };
    const found = model.marks.find((m) => model.bodyStart + m.mark.start === seen.start);
    if (!found?.entryId) return { ok: false, reason: "stale" };
    const r = diachronicReview.decide(text, found.entryId, seen.raw, decision);
    return r.ok ? r : { ok: false, reason: r.reason };
  });
  if (!out.ok) new Notice(refusal(out.reason));
  return out.ok;
}
