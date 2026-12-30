// vendored from obsidian-kit@0.172.0, src/apps/diachronic/obsidian/commands.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Notice, parseYaml, type App, type TFile } from "obsidian";
import { quietDocHead, readDocMeta } from "../core/doc-meta";
import { markRound, settledBase, startDocument, type MarkResult } from "../core/marking";
import { prepareRelease } from "../core/release";
import { diachronicReview } from "../core/review";
import { splitDoc } from "../core/meta-zone";
import { findStand } from "../core/stand-plan";
import type { DocMeta } from "../core/types";
import type { DiachronicSettings } from "../core/settings";
import { reconstruct, type StoredStand } from "../../../kit/version-chain";
import { t } from "../../../kit/i18n";
import { readDoc, writeDoc, type ActiveDoc, type Refused } from "./editor-io";
import type { ConfirmOptions } from "../../../kit-obsidian/confirm";
import { noteReviewSource } from "../../../kit-obsidian/critic-review-panel";
import type { RedlineSegment } from "../../../kit-obsidian/redline";
import type { StandInput, StandStore } from "./stand-setup";

/** `optional`: eine leere Eingabe ist eine gültige Antwort (leere Zeichenfolge), nur Abbruch liefert null. `rows`: Höhe des Feldes, Standard 5. */
export interface CommentPrompt { title: string; placeholder: string; send: string; cancel: string; optional?: boolean; rows?: number; initial?: string }
export interface DiffView { title: string; segments: RedlineSegment[]; labels: { del: string; ins: string }; note?: string }

/** Alles, was ein Befehl oder eine Ansicht braucht — einschließlich der Dialoge, damit Tests sie ersetzen können. */
export interface CommandDeps {
  app: App;
  /** `manifest.id`: unter ihr liegen die Kit-Stände, die vor einem Schreiben ohne Editor entstehen. */
  pluginId: string;
  settings: () => DiachronicSettings;
  stands: StandStore;
  now: () => Date;
  newId: () => string;
  openSettings: () => void;
  /** Anzeigetext einer Zeit (lokale Zeit). */
  when: (iso: string) => string;
  /** Die Notiz, an der gearbeitet wird. */
  doc: () => ActiveDoc | null;
  /** KI-Korrektur und Prüffassung (Variante C); ohne sie fehlen die Knöpfe. */
  correct?: (doc: ActiveDoc) => Promise<void>;
  openPage?: (doc: ActiveDoc) => void;
  ui: {
    confirm: (opts: ConfirmOptions) => Promise<boolean>;
    askComment: (opts: CommentPrompt) => Promise<string | null>;
    showDiff: (opts: DiffView) => void;
    /** Beim Zurückschicken: die Notiz oder das Redline-PDF; `null` bei Abbruch. */
    askSendForm: () => Promise<"note" | "pdf" | null>;
    /** Eine Notiz aus der Liste wählen (`preferred` steht vorn); `null` bei Abbruch. */
    pickNote: (files: TFile[], preferredStem: string) => Promise<TFile | null>;
  };
}

/** Warum nicht geschrieben wurde, als Satz: der fertige Satz des Schreibwegs (er nennt die Notiz), sonst der Text zum Grund. */
export function refusal(why: string | { reason: string; message?: string }): string {
  if (typeof why !== "string" && why.message !== undefined) return why.message;
  const reason = typeof why === "string" ? why : why.reason;
  const key = `notice.refused.${reason}`;
  const text = t(key);
  return text === key ? reason : text;
}

/** Der Name der Person; ohne ihn schreibt das Plugin nichts (der Autor steht in jedem Vorschlag). */
export function authorOrNotice(deps: CommandDeps): string | null {
  const name = deps.settings().authorName;
  if (name === "") {
    new Notice(t("notice.needName"));
    deps.openSettings();
    return null;
  }
  return name;
}

/** Meldet nach einem `load`, was der Store nicht lesen konnte (übersprungen) oder nur verändert fand (geladen, aber zu prüfen). */
export function reportStandProblems(stands: StandStore): void {
  if (stands.skipped > 0) new Notice(t("notice.stands", stands.skipped));
  if (stands.altered > 0) new Notice(t("notice.standsAltered", stands.altered));
}

export async function readText(deps: CommandDeps, doc: ActiveDoc): Promise<string> {
  return readDoc(deps.app, doc);
}

export type Incoming =
  | { ok: true; text: string }
  | { ok: false; reason: "already-held"; round: number }
  | { ok: false; reason: "refused"; why: string; message?: string };

/** Was „Als Eingang festhalten“ aus der Notiz machte: Kennung `id`, Runde 1, Autorin bei den Beteiligten. Schreibt nichts. */
export function planIncoming(text: string, id: string, author: string): Incoming {
  const existing = readDocMeta(text);
  if (existing) return { ok: false, reason: "already-held", round: existing.round };
  const r = startDocument(text, { id, version: null, participants: [], author });
  return r.ok ? { ok: true, text: quietDocHead(r.content, parseYaml) } : { ok: false, reason: "refused", why: r.reason };
}

export function incomingStand(note: string, author: string): StandInput {
  return { note, reason: "incoming", author, round: 1, version: null };
}

/** Der ganze Schritt „Als Eingang festhalten“ (Befehl, Knopf, CLI): Frontmatter schreiben, dann den Stand speichern. */
export async function writeIncoming(deps: CommandDeps, doc: ActiveDoc, author: string): Promise<Incoming> {
  const id = deps.newId();
  const before = planIncoming(await readText(deps, doc), id, author);
  if (!before.ok) return before;
  let planned: Incoming = before;
  let written = "";
  const out = await writeDoc(deps.app, doc, (text) => {
    planned = planIncoming(text, id, author);
    if (!planned.ok) return { ok: false, reason: planned.reason };
    written = planned.text;
    return { ok: true, text: planned.text };
  });
  if (!out.ok) return planned.ok ? { ok: false, reason: "refused", why: out.reason, ...(out.message !== undefined ? { message: out.message } : {}) } : planned;
  await deps.stands.add(id, written, incomingStand(doc.file.path, author));
  return { ok: true, text: written };
}

/**
 * Wogegen die Notiz in der laufenden Runde verglichen wird: der jüngste unter Eingang, „markiert“ und dem eigenen Ausgang. „markiert“ allein zählt nicht.
 * `null`, wenn die Runde weder einen Eingang noch einen Ausgang hat.
 */
export function roundBase(chain: readonly StoredStand[], round: number): StoredStand | null {
  const anchors = [findStand(chain, "incoming", round), findStand(chain, "outgoing", round)];
  if (anchors.every((s) => s === null)) return null;
  let best: StoredStand | null = null;
  for (const s of [...anchors, findStand(chain, "marked", round)]) if (s && (best === null || s.meta.time >= best.meta.time)) best = s;
  return best;
}

/** Ob der Eingang der laufenden Runde fehlt (Notiz empfangen, Stände nicht mitgekommen): dann findet „Änderungen markieren“ keine Basis. Bei unlesbaren Stand-Dateien gilt nichts als fehlend, der Eingang kann darunter sein. */
export async function incomingMissing(stands: StandStore, meta: DocMeta): Promise<boolean> {
  const chain = await stands.load(meta.id);
  return stands.skipped === 0 && roundBase(chain, meta.round) === null;
}

/** Der Ausweg aus dieser Sackgasse: den jetzigen Text als Eingang der Runde speichern. Die Notiz selbst bleibt, wie sie ist. */
async function holdMissingIncoming(deps: CommandDeps, doc: ActiveDoc, author: string): Promise<boolean> {
  const text = await readText(deps, doc);
  const meta = readDocMeta(text);
  if (!meta || !(await incomingMissing(deps.stands, meta))) return false;
  await deps.stands.add(meta.id, text, { note: doc.file.path, reason: "incoming", author, round: meta.round, version: meta.version });
  return true;
}

async function sentInRound(stands: StandStore, meta: DocMeta | null): Promise<boolean> {
  return meta !== null && findStand(await stands.load(meta.id), "outgoing", meta.round) !== null;
}

/** „Als Eingang festhalten“: Kennung vergeben, Frontmatter schreiben, Stand „Runde 1 – Eingang“ speichern. */
export async function holdIncoming(deps: CommandDeps, doc: ActiveDoc): Promise<void> {
  const author = authorOrNotice(deps);
  if (author === null) return;
  const r = await writeIncoming(deps, doc, author);
  if (r.ok) { new Notice(t("notice.held", 1)); return; }
  if (r.reason === "already-held" && await holdMissingIncoming(deps, doc, author)) { new Notice(t("notice.held", r.round)); return; }
  if (r.reason === "already-held" && await sentInRound(deps.stands, readDocMeta(await readText(deps, doc)))) { new Notice(t("notice.sentNotHeld", r.round)); return; }
  new Notice(r.reason === "already-held" ? t("notice.alreadyHeld", r.round) : r.message ?? refusal(r.why));
}

export type MarkBase =
  | { ok: true; meta: DocMeta; baseBody: string }
  | { ok: false; reason: "no-incoming"; round: number }
  | { ok: false; reason: "zone-broken" | "zone-unreadable" };

/** Wogegen „Änderungen markieren“ vergleicht. `current` ist der jetzige Text: seine Entscheidungen gelten auch für die Basis. Liest die Stände (danach stehen Probleme in `stands.skipped` und `stands.altered`). */
export async function loadMarkBase(stands: StandStore, meta: DocMeta, current: string): Promise<MarkBase> {
  const chain = await stands.load(meta.id);
  // Nach einem ersten Markieren ist der Stand mit den Marken die Basis: sonst wäre jede Marke von eben beim zweiten Mal eine „neu getippte“ und würde abgelehnt.
  const baseStand = roundBase(chain, meta.round);
  const base = baseStand ? reconstruct(chain, baseStand.meta.id) : null;
  if (!base || !base.ok) return { ok: false, reason: "no-incoming", round: meta.round };
  const split = splitDoc(base.text);
  if (!split.ok) return { ok: false, reason: split.reason };
  const now = splitDoc(current);
  return { ok: true, meta, baseBody: settledBase(split.parts.body, now.ok ? now.parts.entries : []) };
}

/** Der Text der Notiz mit den Unterschieden zur Basis als Vorschlägen. Schreibt nichts. */
export function markText(deps: CommandDeps, text: string, author: string, base: Extract<MarkBase, { ok: true }>): MarkResult {
  return markRound({ text, baseBody: base.baseBody, author, time: deps.now().toISOString(), round: base.meta.round, newId: deps.newId });
}

export function markedStand(note: string, author: string, meta: DocMeta): StandInput {
  return { note, reason: "marked", author, round: meta.round, version: meta.version };
}

export type Marked = { ok: true; count: number } | Refused;

/** Vorschläge in die Notiz schreiben und den Stand „markiert“ speichern (Befehl und CLI). */
export async function writeMarks(deps: CommandDeps, doc: ActiveDoc, author: string, base: Extract<MarkBase, { ok: true }>): Promise<Marked> {
  let count = 0;
  let markedBody = "";
  const out = await writeDoc(deps.app, doc, (text) => {
    const r = markText(deps, text, author, base);
    if (!r.ok) return { ok: false, reason: r.reason };
    count = r.added.length;
    markedBody = r.text;
    return { ok: true, text: r.text };
  });
  if (!out.ok) return out;
  await deps.stands.add(base.meta.id, markedBody, markedStand(doc.file.path, author, base.meta));
  return { ok: true, count };
}

/** „Änderungen markieren“: Unterschied zum Eingang der laufenden Runde als Vorschläge in die Notiz schreiben. */
export async function markChangesCommand(deps: CommandDeps, doc: ActiveDoc): Promise<void> {
  const author = authorOrNotice(deps);
  if (author === null) return;
  const current = await readText(deps, doc);
  const meta = readDocMeta(current);
  if (!meta) { new Notice(t("notice.noIncoming", 1)); return; }
  const base = await loadMarkBase(deps.stands, meta, current);
  reportStandProblems(deps.stands);
  if (!base.ok) { new Notice(base.reason === "no-incoming" ? t("notice.noIncoming", base.round) : refusal(base.reason)); return; }
  const r = await writeMarks(deps, doc, author, base);
  new Notice(r.ok ? t("notice.marked", r.count) : refusal(r));
}

export function manualStand(note: string, author: string, meta: DocMeta, custom: string): StandInput {
  return { note, reason: "manual", author, round: meta.round, version: meta.version, custom };
}

/** „Stand festhalten …“ (Spec § 9.2): den jetzigen Text als Stand speichern, auf Wunsch mit Namen. Ein benannter Stand ist ein Anker. Runde, Status und Notiz bleiben, wie sie sind. */
export async function saveStandCommand(deps: CommandDeps, doc: ActiveDoc): Promise<void> {
  const author = authorOrNotice(deps);
  if (author === null) return;
  const meta = readDocMeta(await readText(deps, doc));
  if (!meta) { new Notice(t("review.notTracked")); return; }
  const name = await deps.ui.askComment({ title: t("saveStand.title"), placeholder: t("saveStand.placeholder"), send: t("saveStand.save"), cancel: t("comment.cancel"), optional: true, rows: 1 });
  if (name === null) return;
  // Nach der Frage noch einmal lesen: in der Zwischenzeit kann weitergeschrieben worden sein, und festgehalten wird, was jetzt dasteht.
  const text = await readText(deps, doc);
  const stand = await deps.stands.add(meta.id, text, manualStand(doc.file.path, author, meta, name));
  new Notice(t("notice.standSaved", stand.meta.name ?? stand.meta.id));
}

/** Die nächste offene Änderung ab dem Cursor (sonst die erste) annehmen oder ablehnen. */
export async function decideNext(deps: CommandDeps, doc: ActiveDoc, decision: "accept" | "reject"): Promise<void> {
  const cursor = doc.editor ? doc.editor.posToOffset(doc.editor.getCursor("to")) : 0;
  let nothing = false;
  // Wie der Tab „Prüfen“: ohne Editor gibt es kein Strg+Z, deshalb legt die Kit-Quelle vorher einen Stand an.
  const out = await noteReviewSource(deps.app, doc.file, { pluginId: deps.pluginId }).write((text) => {
    const model = diachronicReview.readReview(text);
    if ("error" in model) return { ok: false, reason: model.error };
    const next = model.marks.find((m) => model.bodyStart + m.mark.end > cursor) ?? model.marks[0];
    if (!next || !next.entryId) { nothing = true; return { ok: false, reason: "not-found" }; }
    const body = text.slice(model.bodyStart);
    const r = diachronicReview.decide(text, next.entryId, body.slice(next.mark.start, next.mark.end), decision);
    return r.ok ? r : { ok: false, reason: r.reason };
  });
  if (!out.ok) new Notice(nothing ? t("notice.noChanges") : refusal(out));
}

/** Ob das Kontextmenü „Auswahl kommentieren“ anbietet: eine Auswahl in einer Notiz mit Kennung, sonst liefe der Eintrag ins Leere. */
export function canCommentSelection(editor: { somethingSelected(): boolean; getValue(): string }): boolean {
  return editor.somethingSelected() && readDocMeta(editor.getValue()) !== null;
}

/** Kommentar an der Auswahl im Editor: Befehl und Kontextmenü. */
export async function commentSelection(deps: CommandDeps, doc: ActiveDoc): Promise<void> {
  const ed = doc.editor;
  if (!ed || !ed.somethingSelected()) { new Notice(t("notice.selectFirst")); return; }
  const author = authorOrNotice(deps);
  if (author === null) return;
  const start = ed.posToOffset(ed.getCursor("from"));
  const end = ed.posToOffset(ed.getCursor("to"));
  const selected = ed.getValue().slice(start, end);
  const meta = readDocMeta(ed.getValue());
  if (!meta) { new Notice(t("review.notTracked")); return; }
  // Lehnt das Schreiben ab, kommt die Frage mit dem getippten Text wieder: er bleibt kopierbar und lässt sich erneut schicken; Abbrechen beendet.
  let draft = "";
  for (;;) {
    const body = await deps.ui.askComment({ title: t("comment.title"), placeholder: t("comment.placeholder"), send: t("comment.send"), cancel: t("comment.cancel"), initial: draft });
    if (body === null) return;
    // Das Blatt kann während der Frage in die Leseansicht gewechselt sein: dann erst ein Stand (wie in `decideNext`).
    const out = await noteReviewSource(deps.app, doc.file, { pluginId: deps.pluginId }).write((text) => {
      // `start`/`end` zählen im Editortext (LF). Die Datei kann CRLF tragen oder inzwischen geändert sein: dann nichts schreiben statt verschoben.
      if (text.slice(start, end) !== selected) return { ok: false, reason: "stale" };
      const r = diachronicReview.addComment(text, { start, end }, { author, time: deps.now().toISOString(), round: meta.round, body, newId: deps.newId });
      return r.ok ? r : { ok: false, reason: r.reason };
    });
    if (out.ok) return;
    new Notice(refusal(out));
    draft = body;
  }
}

/** Freigeben: erst die Bestätigung, dann der Text als Stand „vor der Freigabe“, dann schreiben, dann die Fassung als Stand „vN“ (Spec § 10.5, § 9.2). */
export async function releaseCommand(deps: CommandDeps, doc: ActiveDoc): Promise<void> {
  const author = authorOrNotice(deps);
  if (author === null) return;
  const text = await readText(deps, doc);
  const meta = readDocMeta(text);
  if (!meta) { new Notice(t("review.notTracked")); return; }
  const check = prepareRelease(text, meta);
  if (!check.ok) {
    new Notice(check.reason === "open-changes" ? t(check.open === 1 ? "release.openOne" : "release.openMany", check.open) : refusal(check.reason));
    return;
  }
  const ok = await deps.ui.confirm({
    title: t("release.title", check.meta.version ?? ""),
    message: [t("release.message", check.meta.version ?? ""), t("release.hint")],
    confirmLabel: t("release.confirm", check.meta.version ?? ""), cancelLabel: t("comment.cancel"), warning: true,
  });
  if (!ok) return;
  await deps.stands.add(meta.id, text, { note: doc.file.path, reason: "manual", author, round: meta.round, version: meta.version, custom: t("stand.beforeRelease") });
  let released = "";
  let version: string | null = null;
  const out = await writeDoc(deps.app, doc, (current) => {
    const m = readDocMeta(current);
    if (!m) return { ok: false, reason: "not-tracked" };
    const r = prepareRelease(current, m);
    if (!r.ok) return { ok: false, reason: r.reason };
    released = r.text;
    version = r.meta.version;
    return { ok: true, text: r.text };
  });
  if (!out.ok) { new Notice(refusal(out)); return; }
  await deps.stands.add(meta.id, released, { note: doc.file.path, reason: "release", author, round: meta.round, version });
  new Notice(t("release.done", version ?? ""));
}
