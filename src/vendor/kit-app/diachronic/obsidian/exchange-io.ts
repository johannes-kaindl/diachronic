// vendored from obsidian-kit@0.178.0, src/apps/diachronic/obsidian/exchange-io.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Notice, parseYaml, type App, type TFile } from "obsidian";
import { commitFolderOf } from "../core/commit-note";
import { quietDocHead, readDocMeta } from "../core/doc-meta";
import { classifyIncoming, planTakeOver, prepareSend, unmarkedChanges } from "../core/exchange";
import { markRound } from "../core/marking";
import { mergeNotes, type MergeRefusal } from "../core/merge";
import { joinDoc, splitDoc } from "../core/meta-zone";
import { findStand } from "../core/stand-plan";
import { FM_KEYS, type DocMeta } from "../core/types";
import { sameNoteText } from "../../../kit/note-edit";
import { actionNotice } from "../../../kit-obsidian/action-notice";
import { pickNote } from "../../../kit-obsidian/pick-note";
import { runReported } from "../../../kit-obsidian/run-reported";
import { shareExport, shareExportStrings } from "../../../kit-obsidian/share-export";
import { isInFolder } from "../../../kit/folder-scope";
import { errorMessage } from "../../../kit/error-message";
import { getLang, t } from "../../../kit/i18n";
import { reconstruct, type StoredStand } from "../../../kit/version-chain";
import { authorOrNotice, loadMarkBase, markChangesCommand, markedStand, readText, refusal, type CommandDeps } from "./commands";
import { writeDoc, type ActiveDoc, type Refused, type WriteOutcome } from "./editor-io";
import { buildPdf, MIME_PDF } from "./pdf-export";
import { diffSegments, readableText } from "./stands-panel";

/** Liegt der Pfad im Stand-Ordner oder im Ordner der Commit-Notizen (oder ist es einer der Ordner selbst)? Beide sind bewachte Grenzen: was darin liegt, ist nie eine Ankunft und nie ein Ziel, deshalb die weite Lesart des Dateisystems (Groß-/Kleinschreibung, Punkte und Leerzeichen am Ende). */
const inStandFolder = (deps: CommandDeps, path: string): boolean => {
  const s = deps.settings();
  return isInFolder(path, s.standFolder, { self: true, reading: "filesystem" }) || isInFolder(path, commitFolderOf(s.standFolder, s.commitFolder), { self: true, reading: "filesystem" });
};

/** Die Notizen mit dieser Kennung unter anderen Pfaden (die Stände folgen der Kennung, nicht dem Pfad). Mehr als eine heißt: welche gemeint ist, weiß niemand. */
export function findNotesById(deps: CommandDeps, id: string, except: TFile): TFile[] {
  return deps.app.vault.getMarkdownFiles().filter((f) => {
    if (f.path === except.path || inStandFolder(deps, f.path)) return false;
    return deps.app.metadataCache.getFileCache(f)?.frontmatter?.[FM_KEYS.id] === id;
  });
}

/** Eine Notiz aus der Liste wählen; „Brief (1)“ gehört vermutlich zu „Brief“, deshalb stehen Notizen mit gleichem Namensstamm vorn. */
export function pickTarget(app: App, files: TFile[], preferredStem: string): Promise<TFile | null> {
  const same = (f: TFile): number => (f.basename === preferredStem ? 0 : 1);
  return pickNote(app, { files, sort: (a, b) => same(a) - same(b), strings: { lang: getLang() } });
}

/** Eine neu angekommene Datei: bekannte Kennung → Übernehmen anbieten, fremde Kennung → in Notiz übernehmen oder als neues Dokument führen. Nie von selbst. */
export async function handleArrival(deps: CommandDeps, file: TFile, verbose = false): Promise<void> {
  if (file.extension !== "md" || inStandFolder(deps, file.path)) return;
  const text = await deps.app.vault.read(file);
  const meta = readDocMeta(text);
  const matches = meta ? findNotesById(deps, meta.id, file) : [];
  if (matches.length > 1) { new Notice(t("arrive.several", file.basename, matches.map((f) => f.path).join(", "))); return; }
  const target = matches[0] ?? null;
  const kind = classifyIncoming(meta, () => target !== null);
  if (kind === "no-id" || meta === null) { if (verbose) new Notice(t("arrive.noId")); return; }
  if (kind === "known" && target) {
    actionNotice(t("arrive.known", file.basename, target.basename, meta.round), [
      { label: t("arrive.takeOver", meta.round), run: () => { runReported(() => takeOverFlow(deps, file, target, text)); } },
    ]);
    return;
  }
  actionNotice(t("arrive.unknown", file.basename), [
    { label: t("arrive.adopt"), run: () => { runReported(() => adoptFlow(deps, file, text)); } },
    { label: t("arrive.asNew"), run: () => { runReported(() => trackAsNew(deps, file, text)); } },
  ]);
}

/** Ein Dokument mit fremder Kennung als neues Dokument führen: nur der Eingangsstand entsteht, die Datei bleibt, wo sie ist. */
async function trackAsNew(deps: CommandDeps, file: TFile, text: string): Promise<void> {
  const author = authorOrNotice(deps);
  const meta = readDocMeta(text);
  if (author === null || meta === null) return;
  await deps.stands.add(meta.id, text, { note: file.path, reason: "incoming", author, round: meta.round, version: meta.version });
  new Notice(t("arrive.tracked", file.basename, meta.round));
}

async function adoptFlow(deps: CommandDeps, file: TFile, text: string): Promise<void> {
  const candidates = deps.app.vault.getMarkdownFiles().filter((f) => f.path !== file.path && !inStandFolder(deps, f.path));
  const target = await deps.ui.pickNote(candidates, file.basename.replace(/ \(\d+\)$/, ""));
  if (target) await takeOverFlow(deps, file, target, text, true);
}

function latest(chain: readonly StoredStand[]): StoredStand | null {
  let best: StoredStand | null = null;
  for (const s of chain) if (best === null || s.meta.time >= best.meta.time) best = s;
  return best;
}

/** Warum nicht zusammengeführt wurde. */
type Why = MergeRefusal | "no-base" | "round" | "stands";

type Planned =
  | { ok: true; text: string; round: number; /** Überlappende Stellen; `null`, wenn nichts zusammengeführt wurde. */ merged: number | null }
  | { ok: false; reason: "older-round" | "unchanged" }
  | { ok: false; reason: "both-changed"; why: Why; ours: string; theirs: string };

/**
 * Die Übernahme samt Zusammenführen. Zusammengeführt wird nur, wenn die Datei eindeutig auf den Ausgang dieser Runde antwortet (ihre Runde ist die nächste) und alle Stände
 * lesbar sind. Alles, was die Gegenseite frei geändert hat, steht danach als Vorschlag gegenüber dem eigenen Text (annehmen = ihre Fassung, ablehnen = die eigene).
 * Ein Stand „markiert“ entsteht dabei nicht: die eigenen Änderungen bleiben so als unmarkiert erkennbar.
 */
function planned(deps: CommandDeps, chain: readonly StoredStand[], skipped: number, targetText: string, baseText: string | null, incomingText: string, adopt: boolean, meta: DocMeta): Planned {
  const plan = planTakeOver(targetText, baseText, incomingText, adopt);
  if (plan.ok) return { ...plan, merged: null };
  if (plan.reason !== "both-changed") return { ok: false, reason: plan.reason };
  const refused = (why: Why): Planned => ({ ok: false, reason: "both-changed", why, ours: plan.ours, theirs: plan.theirs });
  const mine = readDocMeta(targetText);
  if (skipped > 0) return refused("stands");
  // Gleiche Runde kann auch heißen: die beiden Dateien sind vertauscht, oder die Antwort gilt einem früheren Senden.
  if (!mine || meta.round !== mine.round + 1) return refused("round");
  const sent = findStand(chain, "outgoing", mine.round);
  const base = sent ? reconstruct(chain, sent.meta.id) : null;
  if (!base?.ok) return refused("no-base");
  const m = mergeNotes(base.text, targetText, incomingText);
  if (!m.ok) return refused(m.why);
  const [was, now, theirs] = [base.text, targetText, incomingText].map((s) => splitDoc(s));
  if (!was?.ok || !now?.ok || !theirs?.ok) return refused("unclear");
  const round = meta.round;
  const merged = { ok: true as const, round, merged: m.conflicts };
  const plain = joinDoc(m.parts);
  // Nur Marken von drüben und keine Überschneidung: ihre Änderungen sind schon als Vorschläge zu sehen.
  if (m.conflicts === 0 && !unmarkedChanges(theirs.parts.body, was.parts.body)) return { ...merged, text: plain };
  const sender = meta.participants.find((p) => p !== deps.settings().authorName) ?? t("takeover.otherSide");
  const marked = markRound({ text: joinDoc({ ...m.parts, body: m.theirs }), baseBody: now.parts.body, author: sender, time: deps.now().toISOString(), round, newId: deps.newId });
  if (marked.ok) return { ...merged, text: marked.text };
  return marked.reason === "nothing-changed" ? { ...merged, text: plain } : refused("unclear");
}

/** Was ein Übernehmen vorfände: die Basis und der Plan. `open` ist gesetzt, wenn die Notiz die gerade bearbeitete ist. Schreibt nichts. */
export async function planArrival(deps: CommandDeps, target: TFile, incomingText: string, adopt: boolean, open: ActiveDoc | null) {
  const meta = readDocMeta(incomingText);
  if (meta === null) return null;
  // Wie `writeDoc` liest: Steht die Notiz irgendwo im Editor, gilt sein Text, nicht die Platte dahinter.
  const targetText = await readText(deps, open ?? { file: target, editor: null });
  const chain = await deps.stands.load(meta.id);
  const skipped = deps.stands.skipped;
  const out = findStand(chain, "outgoing");
  const baseStand = out ?? latest(chain);
  const baseRaw = baseStand ? reconstruct(chain, baseStand.meta.id) : null;
  const baseText = adopt ? targetText : baseRaw && baseRaw.ok ? baseRaw.text : null;
  const made = planned(deps, chain, skipped, targetText, baseText, incomingText, adopt, meta);
  const plan: Planned = made.ok ? { ...made, text: quietDocHead(made.text, parseYaml) } : made;
  return { meta, incomingText, targetText, baseText, noOutgoing: !adopt && !out && baseText !== null, plan };
}

export type Arrival = NonNullable<Awaited<ReturnType<typeof planArrival>>>;

export type Takeable = Arrival & { plan: { ok: true } };

/** Die Datei in den Papierkorb, aber nur, wenn sie noch so dasteht, wie sie gelesen wurde. `false`: sie liegt noch. */
async function trashSeen(deps: CommandDeps, file: TFile, seen: string): Promise<boolean> {
  try {
    if ((await deps.app.vault.read(file)) !== seen) return false;
    await deps.app.fileManager.trashFile(file);
    return true;
  } catch {
    return false;
  }
}

/** Den geplanten Übernahme-Schritt schreiben: Stand der bisherigen Notiz, Inhalt, Stand „Eingang“, Kopie in den Papierkorb. Hat sich die Notiz seit dem Planen geändert (Sync, Tippen während der Frage), wird nichts überschrieben. */
export async function applyTakeOver(deps: CommandDeps, incomingFile: TFile, target: TFile, a: Takeable, author: string, open: ActiveDoc | null): Promise<{ ok: true; doc: ActiveDoc; kept: boolean } | Refused> {
  const { meta, targetText, incomingText, plan } = a;
  const before = readDocMeta(targetText);
  await deps.stands.add(meta.id, targetText, { note: target.path, reason: "manual", author, round: before?.round ?? Math.max(1, plan.round - 1), version: before?.version ?? null, custom: t("stand.beforeTakeover", plan.round) });
  const doc: ActiveDoc = open ?? { file: target, editor: null };
  const written = await writeDoc(deps.app, doc, (current) => (sameNoteText(current, targetText) ? { ok: true, text: plan.text } : { ok: false, reason: "stale" }));
  if (!written.ok) return written;
  // Der Eingang ist, was ankam: nach einem Zusammenführen bleiben die eigenen Änderungen so als Unterschied sichtbar.
  await deps.stands.add(meta.id, incomingText, { note: target.path, reason: "incoming", author, round: plan.round, version: meta.version });
  const kept = incomingFile.path !== target.path && !(await trashSeen(deps, incomingFile, incomingText));
  return { ok: true, doc, kept };
}

/**
 * Die zurückgekommene Datei als nächste Runde übernehmen (Spec § 10.2): Stand der bisherigen Notiz, Inhalt in die Notiz,
 * Stand „Runde N – Eingang“, Kopie in den Papierkorb — alles nach einer Bestätigung, und nichts, wenn beide Seiten geändert haben.
 * `adopt`: Die Notiz wurde vom Nutzer gewählt und trägt keine Vorgeschichte; ihr jetziger Text ist die Basis, der Stand davor bleibt.
 */
export async function takeOverFlow(deps: CommandDeps, incomingFile: TFile, target: TFile, incomingText: string, adopt = false): Promise<void> {
  const author = authorOrNotice(deps);
  if (author === null) return;
  // Ist die Notiz im Editor offen, gilt der Text im Editor: der Speicherstand auf der Platte hinkt dem Tippen bis zu zwei Sekunden hinterher.
  const active = deps.doc();
  const open = active && active.file.path === target.path ? active : null;
  const a = await planArrival(deps, target, incomingText, adopt, open);
  if (a === null) return;
  if (a.noOutgoing) new Notice(t("takeover.noOutgoing"));
  const { meta, baseText, plan } = a;
  if (!plan.ok) {
    if (plan.reason !== "both-changed") { new Notice(t(plan.reason === "older-round" ? "takeover.older" : "takeover.unchanged")); return; }
    const d = diffSegments(readableText(plan.ours), readableText(plan.theirs));
    deps.ui.showDiff({ title: t("takeover.bothChanged"), segments: d.segments, labels: { del: t("review.kind.deletion"), ins: t("review.kind.insertion") }, note: `${t(`takeover.why.${plan.why}`)} ${t("takeover.bothNote")}` });
    return;
  }
  const what = plan.merged === null ? t(adopt ? "takeover.messageAdopt" : "takeover.message", target.basename, incomingFile.basename) : t("takeover.messageMerge", target.path, incomingFile.path, plan.merged);
  const ok = await deps.ui.confirm({
    title: t("takeover.title", plan.round),
    message: [what, t("takeover.hint")],
    confirmLabel: t("takeover.confirm", plan.round), cancelLabel: t("comment.cancel"), warning: false,
  });
  if (!ok) return;

  const r = await applyTakeOver(deps, incomingFile, target, { ...a, plan }, author, open);
  if (!r.ok) { new Notice(refusal(r)); return; }
  new Notice(plan.merged === null ? t("takeover.done", plan.round) : t("takeover.merged", plan.merged));
  if (r.kept) new Notice(t("takeover.kept", incomingFile.path));
  // Nach einem Zusammenführen kein Eingangsvergleich: er schriebe der Gegenseite auch die eigenen Änderungen zu.
  if (plan.merged !== null) return;

  // Eingangsvergleich: freie Änderungen der Gegenseite als Vorschläge mit ihrem Namen setzen.
  const baseSplit = baseText !== null ? splitDoc(baseText) : null;
  const newSplit = splitDoc(plan.text);
  if (baseSplit?.ok && newSplit.ok && unmarkedChanges(newSplit.parts.body, baseSplit.parts.body)) {
    await offerCompare(deps, r.doc, baseSplit.parts.body, meta.participants.filter((p) => p !== author)[0], plan.round);
  }
}

/** Die freien Änderungen gegenüber `baseBody` als Vorschläge von `sender` in die Notiz schreiben und den Stand „markiert“ speichern (Befehlsweg und CLI). `expected`: nur über genau diesem Text. */
export async function markReturned(deps: CommandDeps, doc: ActiveDoc, baseBody: string, sender: string, round: number, expected?: string): Promise<WriteOutcome> {
  let written = "";
  const out = await writeDoc(deps.app, doc, (text) => {
    if (expected !== undefined && !sameNoteText(text, expected)) return { ok: false, reason: "stale" };
    const r = markRound({ text, baseBody, author: sender, time: deps.now().toISOString(), round, newId: deps.newId });
    if (!r.ok) return { ok: false, reason: r.reason };
    written = r.text;
    return { ok: true, text: r.text };
  });
  const meta = out.ok ? readDocMeta(written) : null;
  if (meta) await deps.stands.add(meta.id, written, markedStand(doc.file.path, sender, { ...meta, round }));
  return out;
}

async function offerCompare(deps: CommandDeps, doc: ActiveDoc, baseBody: string, knownSender: string | undefined, round: number): Promise<void> {
  const sender = knownSender ?? await deps.ui.askComment({ title: t("compare.senderName"), placeholder: t("compare.senderPlaceholder"), send: t("comment.send"), cancel: t("comment.cancel"), rows: 1 });
  if (sender === null) return;
  const ok = await deps.ui.confirm({ title: t("compare.title"), message: [t("compare.message", sender)], confirmLabel: t("compare.confirm"), cancelLabel: t("comment.cancel"), warning: false });
  if (!ok) return;
  const out = await markReturned(deps, doc, baseBody, sender, round);
  new Notice(out.ok ? t("compare.done", sender) : refusal(out));
}

/** Ob die Notiz seit der Basis der Runde Änderungen trägt, die nicht als Vorschläge markiert sind; `no-base`: es gibt nichts zum Vergleichen. */
export async function unmarkedState(deps: CommandDeps, text: string, meta: DocMeta): Promise<"clean" | "unmarked" | "no-base"> {
  const base = await loadMarkBase(deps.stands, meta, text);
  const cur = splitDoc(text);
  if (!base.ok || !cur.ok) return "no-base";
  return unmarkedChanges(cur.parts.body, base.baseBody) ? "unmarked" : "clean";
}

/** Zurückschicken (Spec § 10.7): unmarkierte Änderungen melden, Runde hochzählen, Stand „Runde N – Ausgang“, Teilen-Menü. */
export async function sendBack(deps: CommandDeps, doc: ActiveDoc): Promise<void> {
  const author = authorOrNotice(deps);
  if (author === null) return;
  const text = await readText(deps, doc);
  const meta = readDocMeta(text);
  if (meta === null) { new Notice(t("review.notTracked")); return; }
  const state = await unmarkedState(deps, text, meta);
  if (state !== "clean") {
    actionNotice(t(state === "unmarked" ? "send.unmarked" : "send.noBase"), [
      ...(state === "unmarked" ? [{ label: t("send.markFirst"), run: () => { runReported(() => markChangesCommand(deps, doc)); } }] : []),
      { label: t("send.sendAnyway"), run: () => { runReported(() => doSend(deps, doc, author)); } },
    ]);
    return;
  }
  await doSend(deps, doc, author);
}

/** Runde hochzählen und den Stand „Ausgang“ speichern; das Teilen ist Sache des Aufrufers. `text` ist die Fassung für die Gegenseite, der Stand hält die der Notiz. */
export async function writeSend(deps: CommandDeps, doc: ActiveDoc, author: string): Promise<{ ok: true; text: string; round: number } | Refused> {
  let sent = "";
  let outgoing = "";
  let round = 0;
  let version: string | null = null;
  let id = "";
  const out = await writeDoc(deps.app, doc, (text) => {
    const meta = readDocMeta(text);
    if (meta === null) return { ok: false, reason: "not-tracked" };
    const p = prepareSend(text, meta, author);
    if (!p.ok) return p;
    sent = p.text; outgoing = p.outgoing; round = p.meta.round; version = p.meta.version; id = p.meta.id;
    return { ok: true, text: p.text };
  });
  if (!out.ok) return out;
  await deps.stands.add(id, sent, { note: doc.file.path, reason: "outgoing", author, round, version });
  return { ok: true, text: outgoing, round };
}

export const EXPORT_DIR = ".diachronic-export";

async function doSend(deps: CommandDeps, doc: ActiveDoc, author: string): Promise<void> {
  // Vor dem Hochzählen gefragt: ein Abbruch hinterlässt weder Runde noch Stand.
  const form = await deps.ui.askSendForm();
  if (form === null) return;
  const r = await writeSend(deps, doc, author);
  if (!r.ok) { new Notice(r.reason === "not-tracked" ? t("review.notTracked") : refusal(r)); return; }
  const strings = shareExportStrings(getLang());
  if (form === "note") {
    await shareExport(deps.app, new TextEncoder().encode(r.text), { dir: EXPORT_DIR, fileName: doc.file.name, mime: "text/markdown", strings });
    return;
  }
  let pdf: ReturnType<typeof buildPdf>;
  try { pdf = buildPdf(deps, doc, r.text, "redline"); } catch (e) { pdf = { ok: false, message: errorMessage(e) }; }
  // Die Runde ist gezählt, der Stand gespeichert: es fehlt nur das PDF, und das nennt die Meldung.
  if (!pdf.ok) { new Notice(t("notice.pdfFailed", pdf.message)); return; }
  if (pdf.dropped > 0) new Notice(t("notice.pdfDropped", pdf.dropped));
  await shareExport(deps.app, pdf.bytes, { dir: EXPORT_DIR, fileName: `${pdf.baseName}.pdf`, mime: MIME_PDF, strings });
}
