// vendored from obsidian-kit@0.178.0, src/apps/diachronic/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The plugin's actions at the Obsidian CLI (`diachronic:<name>`), under the contract of the kit (`cli-actions`).
// Each action translates parameters into the call the surface makes and the result into an answer; the work itself is in
// `commands.ts`, `stands-panel.ts` and the core. The answers are English and do not go through the plugin's i18n.
import { parseYaml, TFile } from "obsidian";
import { commitFolderOf } from "../core/commit-note";
import { quietDocHead, readDocMeta } from "../core/doc-meta";
import { authorSlotOf, diachronicReview } from "../core/review";
import { splitDoc } from "../core/meta-zone";
import type { DiachronicSettings } from "../core/settings";
import { prepareRelease } from "../core/release";
import { findStand, standInfo } from "../core/stand-plan";
import type { DocMeta } from "../core/types";
import { markSpan } from "../../../kit/critic-compare";
import { cliTargetNote, type CliAction, type CliCall } from "../../../kit-obsidian/cli-actions";
import { noteReviewSource } from "../../../kit-obsidian/critic-review-panel";
import type { ReviewChange, ReviewComment, ReviewItem } from "../../../kit-obsidian/review-list";
import { CliActionError, cliCount, cliLimit, cliShown, cliStateText, type CliOutcome } from "../../../kit/cli-contract";
import { reconstruct, type StoredStand } from "../../../kit/version-chain";
import { t } from "../../../kit/i18n";
import { visibleLine } from "../../../kit/visible-line";
import {
  incomingMissing, incomingStand, loadMarkBase, manualStand, markedStand, markText, planIncoming, readText, writeIncoming, writeMarks,
  type CommandDeps, type Incoming, type MarkBase,
} from "./commands";
import { docFor, writeDoc, type ActiveDoc } from "./editor-io";
import { applyTakeOver, EXPORT_DIR, findNotesById, markReturned, planArrival, unmarkedState, writeSend } from "./exchange-io";
import { unmarkedChanges } from "../core/exchange";
import { sameNoteText } from "../../../kit/note-edit";
import type { StandPlan } from "../../../kit-obsidian/stand-store";
import type { StandInput, StandStore } from "./stand-setup";
import { compareTexts, newestFirst, olderFirst } from "./stands-panel";
import { isForeignReviewId } from "../../../kit/critic-review";
import { vaultDirname } from "../../../kit/vault-path";

/** A store of its own for one call: what it could not read and what it wrote belongs to that call. */
export type OpenStore = (onCommitFailed: (path: string, error: unknown) => void, onWritten?: (path: string) => void) => StandStore;

const LIMIT = cliLimit("entries the answer lists", { fallback: 50, max: 500 });
/** Characters of the surrounding line on each side of a change, as in the card. */
const RADIUS = 40;

/** What `diachronic:status` shows: settings and switches. The name of the author is not shown, only whether one is set. */
export function cliState(s: DiachronicSettings): Record<string, unknown> {
  return {
    author_set: s.authorName !== "",
    stand_folder: cliStateText(s.standFolder),
    stand_note_folder: cliStateText(commitFolderOf(s.standFolder, s.commitFolder)),
    hide_stand_folder: s.hideStandFolder,
    color_by_author: s.colorByAuthor,
    review_view: s.reviewView,
    exclusion_offered: s.exclusionOffered,
  };
}

const line = (text: string): string => visibleLine(text, 120, { ellipsis: true });

const unreadableBlock = (path: string, reason: string): CliActionError =>
  new CliActionError("refused", `the Diachronic block at the end of ${path} cannot be read (${reason}); nothing was written`, "Repair the block in the note first.");

const notTracked = (path: string): CliActionError =>
  new CliActionError("refused", `${path} is not tracked: it has no diachronic-id`, "Hold it as incoming first (diachronic:hold-incoming).");

interface Read { file: TFile; doc: ActiveDoc; text: string; meta: DocMeta | null }

async function readNote(deps: CommandDeps, call: CliCall): Promise<Read> {
  const file = cliTargetNote(call);
  const doc = docFor(call.app, file);
  const text = await readText(deps, doc);
  return { file, doc, text, meta: readDocMeta(text) };
}

/** `toReviewItems` builds changes and comments; the list of the kit knows a third kind that this plugin never builds. */
type Item = ReviewChange | ReviewComment;
const isItem = (item: ReviewItem): item is Item => item.kind === "change" || item.kind === "comment";

function itemData(item: Item): Record<string, unknown> {
  if (item.kind === "comment") {
    return { kind: "comment", id: item.id, resolved: item.resolved, anchor: item.anchorText, thread: item.thread.map((c) => ({ author: c.author, time: c.when, text: c.text })) };
  }
  const side = (drop: "ins" | "del"): string => item.segments.filter((s) => s.kind !== drop).map((s) => s.text).join("");
  return { kind: "change", id: item.id, change: item.changeKind, author: item.author, time: item.when, before: side("ins"), after: side("del"), stale: item.stale === true };
}

function itemLine(item: Item, index: number): string {
  if (item.kind === "comment") {
    const first = item.thread[0];
    return `${index + 1}. comment [${item.id}]${item.resolved ? " (resolved)" : ""} ${line(`${first?.author ?? ""}: ${first?.text ?? ""}`)}`;
  }
  const d = itemData(item) as { before: string; after: string };
  return `${index + 1}. ${item.changeKind} [${item.id}]${item.stale === true ? " (stale)" : ""} by ${line(item.author)}: "${line(d.before)}" -> "${line(d.after)}"`;
}

const changeCards = (text: string, meta: DocMeta, model: Exclude<ReturnType<typeof diachronicReview.readReview>, { error: string }>): Item[] =>
  diachronicReview.toReviewCards(model, text, {
    radius: RADIUS, when: (iso) => iso, colorByAuthor: false, slotOf: (a) => authorSlotOf(a, meta), unknownAuthor: "Unknown",
  }).filter(isItem);

/** The open changes as `changes` counts them (cards that are not stale). */
const openChanges = (items: readonly Item[]): number => items.filter((i) => i.kind === "change" && i.stale !== true).length;

/** What the bulk decision saw: the raw text of every open mark, as the view compares (`changesOf`). */
function changeSignature(text: string): string {
  const model = diachronicReview.readReview(text);
  return "error" in model ? model.error : JSON.stringify(model.marks.map((m) => text.slice(model.bodyStart + m.mark.start, model.bodyStart + m.mark.end)));
}

async function listChanges(deps: CommandDeps, call: CliCall): Promise<CliOutcome> {
  const limit = LIMIT.read(call.values);
  const { file, text, meta } = await readNote(deps, call);
  if (!meta) throw notTracked(file.path);
  const model = diachronicReview.readReview(text);
  if ("error" in model) throw unreadableBlock(file.path, model.error);
  const items = changeCards(text, meta, model);
  const changes = openChanges(items);
  const threads = items.filter((i) => i.kind === "comment").length;
  const { shown, more } = cliShown(items, limit, { max: 500 });
  return {
    summary: `${file.path}: ${cliCount(changes, "open change")}, ${cliCount(threads, "comment thread")} (round ${meta.round}).`,
    details: [...shown.map(itemLine), ...more],
    effect: "none",
    data: { note: file.path, round: meta.round, version: meta.version, status: meta.status, open_changes: changes, comment_threads: threads, total: items.length, items: shown.map(itemData) },
  };
}

interface Chain { chain: StoredStand[]; skipped: string[]; altered: string[] }

async function loadChain(openStore: OpenStore, docId: string): Promise<Chain> {
  const store = openStore(() => {});
  const chain = await store.load(docId);
  return { chain, skipped: [...store.skippedFiles], altered: [...store.alteredFiles] };
}

function problemLines(c: Chain): string[] {
  return [...c.skipped.map((p) => `not readable as a stand, left out: ${p}`), ...c.altered.map((p) => `changed after it was saved, please check: ${p}`)];
}

function standData(s: StoredStand): Record<string, unknown> {
  const info = standInfo(s.meta.id);
  return { id: s.meta.id, name: s.meta.name ?? s.meta.id, author: s.meta.author, time: s.meta.time, round: info?.round ?? null, reason: info?.reason ?? null };
}

async function listStands(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const limit = LIMIT.read(call.values);
  const { file, meta } = await readNote(deps, call);
  if (!meta) throw notTracked(file.path);
  const loaded = await loadChain(openStore, meta.id);
  const sorted = newestFirst(loaded.chain);
  const { shown, more } = cliShown(sorted, limit, { max: 500, older: true });
  return {
    summary: `${file.path}: ${cliCount(sorted.length, "stand")} (round ${meta.round}).`,
    details: [
      ...shown.map((s) => `${s.meta.id}: ${line(s.meta.name ?? s.meta.id)} (${line(s.meta.author)}, ${s.meta.time})`),
      ...more,
      ...problemLines(loaded),
    ],
    effect: "none",
    data: { note: file.path, round: meta.round, total: sorted.length, stands: shown.map(standData), skipped: loaded.skipped, altered: loaded.altered },
  };
}

async function diffStands(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const limit = LIMIT.read(call.values);
  const stand = call.values.stand ?? "";
  const against = call.values.against;
  if (against === stand) throw new CliActionError("usage", "stand= and against= name the same stand", "Leave against= out to compare with the current text.");
  const { file, text, meta } = await readNote(deps, call);
  if (!meta) throw notTracked(file.path);
  const loaded = await loadChain(openStore, meta.id);
  const { chain } = loaded;
  const find = (id: string): StoredStand => {
    const found = chain.find((s) => s.meta.id === id);
    if (!found) throw new CliActionError("not-found", `${file.path} has no stand "${id}"`, "List them with diachronic:stands.");
    return found;
  };
  const textOf = (id: string): string => {
    const r = reconstruct(chain, id);
    if (!r.ok) throw new CliActionError("refused", `the stand "${id}" cannot be put together (${r.reason} at ${r.at})`, "Check the stand files of this note.");
    return r.text;
  };
  find(stand);
  if (against !== undefined) find(against);
  const [from, to] = against === undefined ? [stand, null] : olderFirst(chain, stand, against);
  const d = compareTexts(textOf(from), to === null ? text : textOf(to));
  const changed = d.segments.filter((s) => s.kind !== "same");
  const { shown, more } = cliShown(changed, limit, { max: 500 });
  const name = (id: string): string => find(id).meta.name ?? id;
  const inserted = changed.filter((s) => s.kind === "ins").length;
  const deleted = changed.length - inserted;
  return {
    summary: `${file.path}: from "${line(name(from))}" to ${to === null ? "the current text" : `"${line(name(to))}"`}: ${cliCount(inserted, "insertion")}, ${cliCount(deleted, "deletion")}${d.exact ? "" : " (approximate)"}.`,
    details: [...shown.map((s) => `${s.kind}: ${line(s.text)}`), ...more, ...problemLines(loaded)],
    effect: "none",
    data: {
      note: file.path, from, to, exact: d.exact, inserted, deleted, total: changed.length,
      changes: shown.map((s) => ({ kind: s.kind, text: s.text })), skipped: loaded.skipped, altered: loaded.altered,
    },
  };
}

function author(deps: CommandDeps): string {
  const name = deps.settings().authorName;
  if (name === "") throw new CliActionError("refused", "no author name is set, so the plugin writes nothing", "Enter your name in the settings of the plugin.");
  return name;
}

/** What a call that writes did: the note first, then every stand file and stand note the store reported. */
interface Writing { deps: CommandDeps; written: string[]; failedNotes: string[] }

function writing(deps: CommandDeps, openStore: OpenStore): Writing {
  const written: string[] = [];
  const failedNotes: string[] = [];
  const stands = openStore((path) => { failedNotes.push(path); }, (path) => { written.push(path); });
  return { deps: { ...deps, stands }, written, failedNotes };
}

function plannedData(plan: StandPlan): Record<string, unknown> {
  return { new_stand_in: plan.folder, new_stand_note_in: plan.noteFolder, rewritten_stands: plan.rewrites };
}

const PLANNED_NOTE = (plan: StandPlan): string =>
  `A new stand goes to ${plan.folder} and a stand note to ${plan.noteFolder ?? "(none)"}; their random names are known after the run.`;

function writtenOutcome(w: Writing, note: string, summary: string, data: Record<string, unknown>): CliOutcome {
  return {
    summary,
    details: w.failedNotes.map((p) => `the stand note could not be written (the stand is saved): ${p}`),
    effect: "changed",
    paths: [note, ...w.written],
    data: { note, ...data, stand_notes_failed: w.failedNotes },
  };
}

/** Why Obsidian did not take a change to the note, in the words of the command line. */
function notWritten(path: string, reason: string): CliActionError {
  if (reason === "busy") return new CliActionError("refused", `${path} is still being loaded or saved by Obsidian; nothing was written`, "Wait a moment and repeat the call.");
  if (reason === "unconfirmed") return new CliActionError("refused", `${path} was changed, but a property in the sidebar may bring the old value back`, "Look at the note before you repeat the call, or something may be written twice.");
  if (reason === "unsaved") return new CliActionError("refused", `the change to ${path} was not saved`, "Check that Obsidian can save the note (disk space, write access) and look at the note before you repeat the call.");
  return new CliActionError("refused", `${path} could not be written (${reason}); nothing was written`, "Open the note and try again.");
}

function incomingRefusal(path: string, r: Extract<Incoming, { ok: false }>): CliActionError {
  if (r.reason === "refused" && r.message !== undefined) return notWritten(path, r.why);
  return r.reason === "already-held"
    ? new CliActionError("refused", `${path} is already tracked (round ${r.round}); nothing was written`, "List its stands with diachronic:stands.")
    : new CliActionError("refused", `the frontmatter of ${path} cannot be written (${r.why}); nothing was written`, "Repair the block in the note first.");
}

// The first stand folder makes the app ask whether to exclude it from search. A command line cannot be asked, and must not use up the question.
async function refuseFirstFolder(deps: CommandDeps, store: StandStore, hint: string): Promise<void> {
  if (!deps.settings().exclusionOffered && !(await store.hasRoot())) {
    throw new CliActionError("refused", "this would create the stand folder for the first time, and the app then asks a question", hint);
  }
}

/** Everything both halves of `hold-incoming` check before anything is written. */
async function preparedIncoming(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<{ read: Read; name: string; plan: StandPlan }> {
  const name = author(deps);
  const read = await readNote(deps, call);
  const planned = planIncoming(read.text, "new-document", name);
  if (!planned.ok) throw incomingRefusal(read.file.path, planned);
  const store = openStore(() => {});
  await refuseFirstFolder(deps, store, "Hold the first note as incoming in the app; after that the command line can.");
  const plan = await store.plan("new-document", planned.text, incomingStand(read.file.path, name));
  return { read, name, plan };
}

async function previewIncoming(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const { read, plan } = await preparedIncoming(deps, openStore, call);
  // The document id is made when it is written, so the folder of its stands is named only up to the stand folder.
  const folder = vaultDirname(plan.folder);
  const shown: StandPlan = { ...plan, folder };
  return {
    summary: `Would hold ${read.file.path} as incoming (round 1).`,
    details: [PLANNED_NOTE(shown)],
    effect: "changed",
    paths: [read.file.path],
    data: { note: read.file.path, round: 1, ...plannedData(shown) },
  };
}

async function doIncoming(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const { read, name } = await preparedIncoming(deps, openStore, call);
  const w = writing(deps, openStore);
  const r = await writeIncoming(w.deps, read.doc, name);
  if (!r.ok) throw incomingRefusal(read.file.path, r);
  return writtenOutcome(w, read.file.path, `Held ${read.file.path} as incoming (round 1).`, { round: 1, document_id: readDocMeta(r.text)?.id ?? null });
}

type Marking =
  | { kind: "nothing"; read: Read; round: number }
  | { kind: "marks"; read: Read; name: string; base: Extract<MarkBase, { ok: true }>; text: string; count: number; exact: boolean };

function markRefusal(path: string, reason: string): CliActionError {
  if (reason === "busy" || reason === "unsaved" || reason === "unconfirmed") return notWritten(path, reason);
  if (reason === "zone-broken" || reason === "zone-unreadable") return unreadableBlock(path, reason);
  return new CliActionError("refused", `the changes in ${path} cannot be written as suggestions (${reason}); nothing was written`, "Open the note and look at the passage.");
}

const nothingToMark = (path: string, round: number): CliOutcome =>
  ({ summary: `${path} has no unmarked changes since the last stand of round ${round}.`, effect: "unchanged", data: { note: path, round, new_suggestions: 0 } });

/** Everything both halves of `mark-changes` check, and what the marking would make of the note. */
async function preparedMarking(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<Marking> {
  const name = author(deps);
  const read = await readNote(deps, call);
  if (!read.meta) throw notTracked(read.file.path);
  const base = await loadMarkBase(openStore(() => {}), read.meta, read.text);
  if (!base.ok) {
    if (base.reason !== "no-incoming") throw unreadableBlock(read.file.path, base.reason);
    throw new CliActionError("refused", `${read.file.path} has no readable incoming stand for round ${base.round}`, "List its stands with diachronic:stands.");
  }
  const r = markText(deps, read.text, name, base);
  if (!r.ok) {
    if (r.reason === "nothing-changed") return { kind: "nothing", read, round: base.meta.round };
    throw markRefusal(read.file.path, r.reason);
  }
  return { kind: "marks", read, name, base, text: r.text, count: r.added.length, exact: r.exact };
}

async function previewMarking(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const m = await preparedMarking(deps, openStore, call);
  if (m.kind === "nothing") return nothingToMark(m.read.file.path, m.round);
  const path = m.read.file.path;
  const plan = await openStore(() => {}).plan(m.base.meta.id, m.text, markedStand(path, m.name, m.base.meta));
  return {
    summary: `Would write ${cliCount(m.count, "suggestion")} into ${path} (round ${m.base.meta.round}).`,
    details: [PLANNED_NOTE(plan), ...plan.rewrites.map((p) => `would rewrite ${p}`)],
    effect: "changed",
    paths: [path, ...plan.rewrites],
    data: { note: path, round: m.base.meta.round, new_suggestions: m.count, exact: m.exact, ...plannedData(plan) },
  };
}

async function doMarking(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const m = await preparedMarking(deps, openStore, call);
  if (m.kind === "nothing") return nothingToMark(m.read.file.path, m.round);
  const path = m.read.file.path;
  const w = writing(deps, openStore);
  const r = await writeMarks(w.deps, m.read.doc, m.name, m.base);
  if (!r.ok) {
    if (r.reason === "nothing-changed") return nothingToMark(path, m.base.meta.round);
    throw markRefusal(path, r.reason);
  }
  return writtenOutcome(w, path, `Wrote ${cliCount(r.count, "suggestion")} into ${path} (round ${m.base.meta.round}).`, { round: m.base.meta.round, new_suggestions: r.count, exact: m.exact });
}

/** Everything both halves of `save-stand` check. The name is one line, as in the app's field; without it the stand is unnamed. */
async function preparedStand(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<{ read: Read; meta: DocMeta; name: string; custom: string }> {
  const name = author(deps);
  const read = await readNote(deps, call);
  if (!read.meta) throw notTracked(read.file.path);
  await refuseFirstFolder(deps, openStore(() => {}), "Save the first stand in the app; after that the command line can.");
  return { read, meta: read.meta, name, custom: (call.values.name ?? "").replace(/\s+/g, " ").trim() };
}

async function previewStand(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const { read, meta, name, custom } = await preparedStand(deps, openStore, call);
  const path = read.file.path;
  const plan = await openStore(() => {}).plan(meta.id, read.text, manualStand(path, name, meta, custom));
  return {
    summary: `Would save the current text of ${path} as a stand (round ${meta.round}).`,
    details: [PLANNED_NOTE(plan), ...plan.rewrites.map((p) => `would rewrite ${p}`)],
    effect: "created",
    // The file name of the new stand is made when it is written: its folder stands for it.
    paths: [plan.folder, ...plan.rewrites],
    data: { note: path, round: meta.round, ...plannedData(plan) },
  };
}

async function doStand(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const { read, meta, name, custom } = await preparedStand(deps, openStore, call);
  const path = read.file.path;
  const w = writing(deps, openStore);
  const stand = await w.deps.stands.add(meta.id, read.text, manualStand(path, name, meta, custom));
  return {
    summary: `Saved the current text of ${path} as the stand "${line(stand.meta.name ?? stand.meta.id)}" (round ${meta.round}).`,
    details: w.failedNotes.map((p) => `the stand note could not be written (the stand is saved): ${p}`),
    effect: "created",
    paths: w.written,
    data: { note: path, round: meta.round, stand: stand.meta.id, stand_notes_failed: w.failedNotes },
  };
}

type Decision = "accept" | "reject";

const noSuchChange = (path: string, id: string): CliActionError =>
  new CliActionError("not-found", `${path} has no open change "${id}"`, "List them with diachronic:changes.");

/** The change `id` decided in `text`; the raw text the core asks for is the one of the mark as it stands now. */
function decided(text: string, path: string, id: string, decision: Decision): { text: string; change: string } {
  // A mark typed by hand is known by its position only: once it is decided, the next one can sit there, so a repeated
  // call would decide something else. The view is safe (it sends the text it shows); the command line refuses.
  if (isForeignReviewId(id)) throw new CliActionError("refused", `"${id}" in ${path} is a mark typed by hand, known only by its position; nothing was written`, "Decide it in the review view.");
  const model = diachronicReview.readReview(text);
  if ("error" in model) throw unreadableBlock(path, model.error);
  const found = model.marks.find((m) => m.entryId === id);
  if (!found) throw noSuchChange(path, id);
  const raw = text.slice(model.bodyStart).slice(found.mark.start, found.mark.end);
  const r = diachronicReview.decide(text, id, raw, decision);
  if (!r.ok) throw new CliActionError("refused", `the change "${id}" in ${path} cannot be decided (${r.reason}); nothing was written`, "Open the note and look at the passage.");
  return { text: r.text, change: found.mark.kind };
}

function decisionOutcome(path: string, id: string, decision: Decision, change: string, preview: boolean): CliOutcome {
  const verb = preview ? `Would ${decision}` : `${decision === "accept" ? "Accepted" : "Rejected"}`;
  return { summary: `${verb} the ${change} [${id}] in ${path}.`, effect: "changed", paths: [path], data: { note: path, id, decision, change } };
}

async function prepareDecision(deps: CommandDeps, call: CliCall, decision: Decision): Promise<{ read: Read; id: string; change: string }> {
  const id = call.values.id ?? "";
  const read = await readNote(deps, call);
  if (!read.meta) throw notTracked(read.file.path);
  return { read, id, change: decided(read.text, read.file.path, id, decision).change };
}

async function previewDecision(deps: CommandDeps, call: CliCall, decision: Decision): Promise<CliOutcome> {
  const { read, id, change } = await prepareDecision(deps, call, decision);
  return decisionOutcome(read.file.path, id, decision, change, true);
}

/** Writes through the same path as the view: through the editor if the note is open, otherwise a copy of the note first. `edit` throws a `CliActionError` to refuse. */
async function throughSource(deps: CommandDeps, call: CliCall, file: TFile, edit: (text: string) => string): Promise<void> {
  let refused: CliActionError | null = null;
  const out = await noteReviewSource(call.app, file, { pluginId: deps.pluginId }).write((text) => {
    try {
      return { ok: true, text: edit(text) };
    } catch (e) {
      if (!(e instanceof CliActionError)) throw e;
      // The view only knows its own reasons; what went wrong is thrown below, in the words of the command line.
      refused = e;
      return { ok: false, reason: "stale" };
    }
  });
  if (!out.ok) throw refused ?? notWritten(file.path, out.reason);
}

async function doDecision(deps: CommandDeps, call: CliCall, decision: Decision): Promise<CliOutcome> {
  const { read, id, change } = await prepareDecision(deps, call, decision);
  const path = read.file.path;
  await throughSource(deps, call, read.file, (text) => decided(text, path, id, decision).text);
  return decisionOutcome(path, id, decision, change, false);
}

const decisionAction = (deps: CommandDeps, decision: Decision): CliAction => ({
  name: decision,
  description: `${decision === "accept" ? "Accept" : "Reject"} one open suggestion of one tracked note, as the review view does. If the note is not open in editing mode, a copy of it is kept first.`,
  writes: true,
  dryRun: true,
  scope: ["path", "file"],
  params: [{ name: "id", value: "<id>", description: "The suggestion, by its id from diachronic:changes. A mark typed by hand (id “foreign:…”) is known by its position only and has to be decided in the review view.", required: true }],
  preview: (call) => previewDecision(deps, call, decision),
  run: (call) => doDecision(deps, call, decision),
});

const WRITES_TO = {
  description: "Besides the note: a stand under the stand folder of the settings and a stand note under the stand-note folder (status: stand_folder, stand_note_folder).",
  state: "stand_folder",
};

/** Everything the bulk decision checks before it writes: a tracked note with a readable block and the first stand folder in place. */
async function preparedBulk(deps: CommandDeps, openStore: OpenStore, call: CliCall, decision: Decision): Promise<{ read: Read; meta: DocMeta; name: string; open: number }> {
  const name = author(deps);
  const read = await readNote(deps, call);
  if (!read.meta) throw notTracked(read.file.path);
  const model = diachronicReview.readReview(read.text);
  if ("error" in model) throw unreadableBlock(read.file.path, model.error);
  await refuseFirstFolder(deps, openStore(() => {}), `Save the first stand in the app; after that the command line can ${decision} all.`);
  return { read, meta: read.meta, name, open: openChanges(changeCards(read.text, read.meta, model)) };
}

const bulkStand = (path: string, name: string, meta: DocMeta): StandInput => ({ note: path, reason: "before-bulk", author: name, round: meta.round, version: meta.version });

const nothingToDecide = (path: string, decision: Decision): CliOutcome =>
  ({ summary: `${path} has no open changes to ${decision}.`, effect: "unchanged", data: { note: path, decision, decided: 0 } });

const decideAllText = (text: string, path: string, decision: Decision): string => {
  const r = diachronicReview.decideAll(text, decision);
  if (!r.ok) throw new CliActionError("refused", `the changes in ${path} cannot be decided (${r.reason}); nothing was written`, "Open the note and look at the passages.");
  return r.text;
};

async function previewBulk(deps: CommandDeps, openStore: OpenStore, call: CliCall, decision: Decision): Promise<CliOutcome> {
  const { read, meta, name, open } = await preparedBulk(deps, openStore, call, decision);
  const path = read.file.path;
  if (open === 0) return nothingToDecide(path, decision);
  decideAllText(read.text, path, decision);
  const plan = await openStore(() => {}).plan(meta.id, read.text, bulkStand(path, name, meta));
  return {
    summary: `Would ${decision} ${cliCount(open, "open change")} in ${path}, after saving a stand of the text as it is.`,
    details: [PLANNED_NOTE(plan), ...plan.rewrites.map((p) => `would rewrite ${p}`)],
    effect: "changed",
    paths: [path, ...plan.rewrites],
    data: { note: path, decision, decided: open, ...plannedData(plan) },
  };
}

const bulkStale = (path: string): CliActionError =>
  new CliActionError("refused", `${path} changed while the call was under way: the open changes are not those it started with; nothing was decided`, "Look at the changes again (diachronic:changes) and repeat the call.");

async function doBulk(deps: CommandDeps, openStore: OpenStore, call: CliCall, decision: Decision): Promise<CliOutcome> {
  const { read, meta, name, open } = await preparedBulk(deps, openStore, call, decision);
  const path = read.file.path;
  if (open === 0) return nothingToDecide(path, decision);
  decideAllText(read.text, path, decision);
  const seen = changeSignature(read.text);
  // As in the view: read again just before the stand, and decide only what was seen.
  const current = await readText(deps, read.doc);
  if (changeSignature(current) !== seen) throw bulkStale(path);
  const w = writing(deps, openStore);
  // First the stand, then the decision: if writing fails, the text is in the stand (as in the view).
  await w.deps.stands.add(meta.id, current, bulkStand(path, name, meta));
  await throughSource(deps, call, read.file, (text) => {
    if (changeSignature(text) !== seen) throw bulkStale(path);
    return decideAllText(text, path, decision);
  });
  return writtenOutcome(w, path, `${decision === "accept" ? "Accepted" : "Rejected"} ${cliCount(open, "open change")} in ${path}.`, { decision, decided: open });
}

const bulkAction = (deps: CommandDeps, openStore: OpenStore, decision: Decision): CliAction => ({
  name: `${decision}-all`,
  description: `${decision === "accept" ? "Accept" : "Reject"} every open suggestion of one tracked note at once, as the review view does after asking; the text as it is now is saved as a stand first. Comments stay. The switch overwrite stands for the question of the app.`,
  writes: true,
  dryRun: true,
  confirm: "overwrite",
  scope: ["path", "file"],
  writesTo: WRITES_TO,
  preview: (call) => previewBulk(deps, openStore, call, decision),
  run: (call) => doBulk(deps, openStore, call, decision),
});


const beforeStand = (path: string, name: string, meta: DocMeta, custom: string): StandInput => manualStand(path, name, meta, custom);

/** Everything `restore` checks before it writes, and the text it would put back. */
async function preparedRestore(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<{ read: Read; meta: DocMeta; name: string; id: string; old: string; label: string; problems: string[] }> {
  const name = author(deps);
  const id = call.values.stand ?? "";
  const read = await readNote(deps, call);
  if (!read.meta) throw notTracked(read.file.path);
  await refuseFirstFolder(deps, openStore(() => {}), "Save the first stand in the app; after that the command line can restore.");
  const loaded = await loadChain(openStore, read.meta.id);
  const { chain } = loaded;
  const found = chain.find((s) => s.meta.id === id);
  if (!found) throw new CliActionError("not-found", `${read.file.path} has no stand "${id}"`, "List them with diachronic:stands.");
  const r = reconstruct(chain, id);
  if (!r.ok) throw new CliActionError("refused", `the stand "${id}" cannot be put together (${r.reason} at ${r.at}); nothing was written`, "Check the stand files of this note.");
  // As the stands tab warns: a stand file that changed after it was saved is still used, and said so.
  return { read, meta: read.meta, name, id, old: r.text, label: found.meta.name ?? id, problems: problemLines(loaded) };
}

async function previewRestore(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const { read, meta, name, id, label, problems } = await preparedRestore(deps, openStore, call);
  const path = read.file.path;
  const plan = await openStore(() => {}).plan(meta.id, read.text, beforeStand(path, name, meta, t("stand.beforeRestore")));
  return {
    summary: `Would put the stand "${line(label)}" back as the text of ${path}, after saving the text as it is.`,
    details: [PLANNED_NOTE(plan), ...plan.rewrites.map((p) => `would rewrite ${p}`), ...problems],
    effect: "changed",
    paths: [path, ...plan.rewrites],
    data: { note: path, stand: id, stand_problems: problems, ...plannedData(plan) },
  };
}

async function doRestore(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const { read, meta, name, id, old, label, problems } = await preparedRestore(deps, openStore, call);
  const path = read.file.path;
  const w = writing(deps, openStore);
  // As in the stands tab: the text now (read again after the checks) goes into a stand first, then the old text is written.
  const current = await readText(deps, read.doc);
  const moved = (): CliActionError => new CliActionError("refused", `${path} changed while the call was under way; the text that was saved as a stand is not the one it would replace, so nothing was written`, "Look at the note again and repeat the call.");
  if (!sameNoteText(current, read.text)) throw moved();
  await w.deps.stands.add(meta.id, current, beforeStand(path, name, meta, t("stand.beforeRestore")));
  // The stand holds `current`: only that text may be replaced.
  let stale = false;
  const out = await writeDoc(call.app, read.doc, (text) => (sameNoteText(text, current) ? { ok: true, text: quietDocHead(old, parseYaml) } : (stale = true, { ok: false, reason: "stale" })));
  if (stale) throw moved();
  if (!out.ok) throw notWritten(path, out.reason);
  // An incoming or marked stand that is brought back also resets the base: it is saved once more as the newest of its kind.
  const info = standInfo(id);
  if (info && (info.reason === "incoming" || info.reason === "marked")) {
    await w.deps.stands.add(meta.id, old, { note: path, reason: info.reason, author: name, round: info.round, version: readDocMeta(old)?.version ?? null });
  }
  const done = writtenOutcome(w, path, `Put the stand "${line(label)}" back as the text of ${path}.`, { stand: id, stand_problems: problems });
  return { ...done, details: [...(done.details ?? []), ...problems] };
}

function releaseRefusal(path: string, r: Extract<ReturnType<typeof prepareRelease>, { ok: false }>): CliActionError {
  if (r.reason === "open-changes") {
    return new CliActionError("refused", `${path} still has ${cliCount(r.open, "open change")}; nothing was written`, "Decide them first (diachronic:accept, reject, accept-all, reject-all).");
  }
  return r.reason === "frontmatter"
    ? new CliActionError("refused", `the frontmatter of ${path} cannot be written; nothing was written`, "Repair the block in the note first.")
    : unreadableBlock(path, r.reason);
}

async function preparedRelease(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<{ read: Read; meta: DocMeta; name: string; next: Extract<ReturnType<typeof prepareRelease>, { ok: true }> }> {
  const name = author(deps);
  const read = await readNote(deps, call);
  if (!read.meta) throw notTracked(read.file.path);
  const next = prepareRelease(read.text, read.meta);
  if (!next.ok) throw releaseRefusal(read.file.path, next);
  await refuseFirstFolder(deps, openStore(() => {}), "Save the first stand in the app; after that the command line can release.");
  return { read, meta: read.meta, name, next };
}

async function previewRelease(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const { read, meta, name, next } = await preparedRelease(deps, openStore, call);
  const path = read.file.path;
  const plan = await openStore(() => {}).plan(meta.id, read.text, beforeStand(path, name, meta, t("stand.beforeRelease")));
  return {
    summary: `Would release ${path} as ${next.meta.version ?? ""}: the comments and highlights go from the text, after saving the text as it is.`,
    details: [PLANNED_NOTE(plan), ...plan.rewrites.map((p) => `would rewrite ${p}`)],
    effect: "changed",
    paths: [path, ...plan.rewrites],
    data: { note: path, version: next.meta.version, ...plannedData(plan) },
  };
}

async function doRelease(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const { read, meta, name } = await preparedRelease(deps, openStore, call);
  const path = read.file.path;
  const w = writing(deps, openStore);
  await w.deps.stands.add(meta.id, read.text, beforeStand(path, name, meta, t("stand.beforeRelease")));
  let released = "";
  let version: string | null = null;
  let refused: CliActionError | null = null;
  const out = await writeDoc(call.app, read.doc, (current) => {
    const m = readDocMeta(current);
    if (!m) { refused = notTracked(path); return { ok: false, reason: "not-tracked" }; }
    const r = prepareRelease(current, m);
    if (!r.ok) { refused = releaseRefusal(path, r); return { ok: false, reason: r.reason }; }
    released = r.text;
    version = r.meta.version;
    return { ok: true, text: r.text };
  });
  if (!out.ok) throw refused ?? notWritten(path, out.reason);
  await w.deps.stands.add(meta.id, released, { note: path, reason: "release", author: name, round: meta.round, version });
  return writtenOutcome(w, path, `Released ${path} as ${version ?? ""}.`, { version });
}

type ThreadOp = "comment" | "reply" | "resolve" | "reopen";

const THREAD_DONE: Record<ThreadOp, [string, string]> = {
  comment: ["Would add a comment behind", "Added a comment behind"],
  reply: ["Would add a reply to", "Added a reply to"],
  resolve: ["Would mark as resolved", "Marked as resolved"],
  reopen: ["Would open again", "Opened again"],
};

/** `text` with the comment, reply or resolved state applied at `id`; refuses in the words of the command line. */
function threadEdited(deps: CommandDeps, text: string, path: string, { id, body, quote, occurrence }: ThreadInput, op: ThreadOp): string {
  // A thread typed by hand is known by its position only, which moves with every edit before it; the command line refuses it as it does for a decision.
  if (isForeignReviewId(id)) throw new CliActionError("refused", `"${id}" in ${path} is a comment typed by hand, known only by its position; nothing was written`, "Use the review view.");
  const meta = readDocMeta(text);
  if (!meta) throw notTracked(path);
  const model = diachronicReview.readReview(text);
  if ("error" in model) throw unreadableBlock(path, model.error);
  const time = deps.now().toISOString();
  const input = { author: author(deps), time, round: meta.round, body, newId: deps.newId };
  const at = quote === undefined ? { entryId: id } : quotedSpan(text, path, quote, occurrence);
  const r = op === "comment" ? diachronicReview.addComment(text, at, input)
    : op === "reply" ? diachronicReview.reply(text, id, input)
      : diachronicReview.setResolved(text, id, op === "resolve", { time, round: meta.round, newId: deps.newId, unknownAuthor: "Unknown" });
  if (!r.ok) {
    if (r.reason === "not-found") throw new CliActionError("not-found", `${path} has no ${op === "comment" ? "change or comment" : "comment thread"} "${id}"`, "List them with diachronic:changes.");
    throw new CliActionError("refused", `the ${op} on "${id}" in ${path} was not written (${r.reason}); nothing was written`, "Open the note and look at the passage.");
  }
  return r.text;
}

/** Where the quoted words stand in the body of the note; refuses when they are not there, or more than once without `occurrence=`. */
function quotedSpan(text: string, path: string, quote: string, occurrence: string | undefined): { start: number; end: number } {
  const model = diachronicReview.readReview(text);
  const split = splitDoc(text);
  if ("error" in model) throw unreadableBlock(path, model.error);
  if (!split.ok) throw unreadableBlock(path, split.reason);
  const found: number[] = [];
  const body = split.parts.body;
  for (let i = body.indexOf(quote); i >= 0; i = body.indexOf(quote, i + quote.length)) found.push(model.bodyStart + i);
  const nth = occurrence === undefined ? null : Number(occurrence);
  if (nth !== null && !(Number.isInteger(nth) && nth >= 1)) throw new CliActionError("usage", "occurrence= is not a positive number", "Count from 1.");
  if (found.length === 0) throw new CliActionError("not-found", `the quoted words are not in the text of ${path}`, "Give quote= exactly as it stands in the note.");
  if (nth === null && found.length > 1) throw new CliActionError("usage", `the quoted words stand ${found.length} times in ${path}`, "Say which with occurrence=, or quote more.");
  const start = found[(nth ?? 1) - 1];
  if (start === undefined) throw new CliActionError("not-found", `${path} has only ${found.length} occurrence(s) of the quoted words`, "Count from 1.");
  const end = start + quote.length;
  // A quote that begins or ends inside a link, an embed, code or an address would cut it in two.
  const from = start - model.bodyStart;
  const to = end - model.bodyStart;
  const cutsUrl = Array.from(body.matchAll(/https?:\/\/[^\s)>\]]+/g)).some((m) => [from, to].some((at) => at > m.index && at < m.index + m[0].length));
  const probe = markSpan(body, from, to, body.slice(from, to));
  if (cutsUrl || (!probe.ok && (probe.reason === "cuts-unit" || probe.reason === "code-block"))) throw new CliActionError("usage", "quote= begins or ends inside a link, an embed, code or a web address", "Quote the whole of it.");
  return { start, end };
}

interface ThreadInput { id: string; body: string; quote?: string | undefined; occurrence?: string | undefined }

async function prepareThread(deps: CommandDeps, call: CliCall, op: ThreadOp): Promise<{ read: Read } & ThreadInput> {
  const id = call.values.id ?? "";
  const body = (call.values.comment ?? "").trim();
  if ((op === "comment" || op === "reply") && body === "") throw new CliActionError("usage", "comment= is empty", "Give the words of the comment.");
  const quote = op === "comment" ? call.values.quote : undefined;
  if (quote !== undefined && quote.trim() === "") throw new CliActionError("usage", "quote= is empty", "Quote words of the note.");
  if (op === "comment" && (quote === undefined) === (id === "")) throw new CliActionError("usage", "give either id= or quote=", "id= puts the comment behind a change, quote= behind words of the text.");
  const read = await readNote(deps, call);
  const input: ThreadInput = { id, body, quote, occurrence: call.values.occurrence };
  threadEdited(deps, read.text, read.file.path, input, op);
  return { read, ...input };
}

const threadOutcome = (path: string, { id, quote }: ThreadInput, op: ThreadOp, preview: boolean): CliOutcome =>
  ({ summary: `${THREAD_DONE[op][preview ? 0 : 1]} ${quote === undefined ? `[${id}]` : `"${line(quote)}"`} in ${path}.`, effect: "changed", paths: [path], data: { note: path, id: quote === undefined ? id : null, action: op } });

const threadAction = (deps: CommandDeps, op: ThreadOp): CliAction => {
  const words = op === "comment" || op === "reply";
  return {
    name: op,
    description: {
      comment: "Add a comment behind one change or comment of one tracked note, by its id from diachronic:changes, as the review view does for a card. The author is the name set in the plugin.",
      reply: "Add a reply to one comment thread of one tracked note; a resolved thread is open again.",
      resolve: "Mark one comment thread of one tracked note as resolved.",
      reopen: "Open a resolved comment thread of one tracked note again.",
    }[op] + " If the note is not open in editing mode, a copy of it is kept first.",
    writes: true,
    dryRun: true,
    scope: ["path", "file"],
    params: [
      { name: "id", value: "<id>", description: op === "comment" ? "The change or comment to put the comment behind, by its id from diachronic:changes. Either id= or quote=." : "The comment thread, by its id from diachronic:changes. A thread typed by hand (id “foreign:…”) is known by its position only and is handled in the review view.", required: op !== "comment" },
      ...(op === "comment" ? [
        { name: "quote", value: "<text>", description: "Words of the note to comment on, exactly as they stand. Either id= or quote=." },
        { name: "occurrence", value: "<n>", description: "Which occurrence of quote= is meant, counted from 1, when it stands more than once." },
      ] : []),
      ...(words ? [{ name: "comment", value: "<text>", description: "The words of the comment.", required: true }] : []),
    ],
    preview: async (call) => { const { read, ...input } = await prepareThread(deps, call, op); return threadOutcome(read.file.path, input, op, true); },
    run: async (call) => {
      const { read, ...input } = await prepareThread(deps, call, op);
      await throughSource(deps, call, read.file, (text) => threadEdited(deps, text, read.file.path, input, op));
      return threadOutcome(read.file.path, input, op, false);
    },
  };
};

/** The actions that move a note between the two sides; `exchange-io` does the writing, as the buttons do. */
function exchangeActions(deps: CommandDeps, openStore: OpenStore): CliAction[] {
  const common = { dryRun: true as const, scope: ["path", "file"] as ["path", "file"], writesTo: WRITES_TO };
  return [
    {
      ...common,
      writes: true,
      name: "send-back",
      description: "Count the round of one tracked note up, save it as the outgoing stand and put a copy into the vault folder .diachronic-export. The share sheet of the app is not opened. Refused while the note has changes that are not marked as suggestions, unless unmarked=send.",
      params: [{ name: "unmarked", value: "<send>", description: "send: send although changes are not marked." }],
      preview: async (call) => { const { read, meta } = await preparedSend(deps, openStore, call); return sendOutcome(read.file, await exportPath(call, read.file, meta.id), meta.round + 1, true); },
      run: async (call) => {
        const { read, name } = await preparedSend(deps, openStore, call);
        const w = writing(deps, openStore);
        const r = await writeSend(w.deps, read.doc, name);
        if (!r.ok) throw notWritten(read.file.path, r.reason);
        if (!(await call.app.vault.adapter.exists(EXPORT_DIR))) await call.app.vault.adapter.mkdir(EXPORT_DIR);
        const copy = await exportPath(call, read.file, readDocMeta(r.text)?.id ?? "");
        await call.app.vault.adapter.write(copy, r.text);
        const done = writtenOutcome(w, read.file.path, sendOutcome(read.file, copy, r.round, false).summary, { round: r.round, copy });
        return { ...done, paths: [...(done.paths ?? []), copy] };
      },
    },
    {
      ...common,
      writes: true,
      name: "take-over",
      description: "Take a returned file (path=) over as the next round of the note that carries the same document id: its text replaces the note, the text before is saved as a stand, and the returned file goes to the trash. When both sides changed, the two are combined only if the file answers the last sending of this round (its round is the next one) and no line was moved; changes of the other side to the text then stand as suggestions, its changes to the frontmatter are taken over directly. Otherwise nothing is written. The switch delete stands for the question of the app.",
      confirm: "delete",
      preview: async (call) => takeOverOutcome(await preparedTakeOver(deps, openStore, call, false), true),
      run: (call) => doTakeOver(deps, openStore, call, false),
    },
    {
      ...common,
      writes: true,
      name: "adopt",
      description: "Take a returned file (path=) with a document id no note has yet into an existing note (into=): as take-over, with the note you name. The switch delete stands for the question of the app.",
      confirm: "delete",
      params: [{ name: "into", value: "<path>", description: "The note that receives the text, by its path in the vault.", required: true }],
      preview: async (call) => takeOverOutcome(await preparedTakeOver(deps, openStore, call, true), true),
      run: (call) => doTakeOver(deps, openStore, call, true),
    },
    {
      ...common,
      writes: true,
      name: "keep-as-new",
      description: "Keep a returned file with a document id no note has yet as a document of its own: save its text as the incoming stand. The file itself stays as it is.",
      preview: async (call) => { const { read, meta } = await preparedKeep(deps, openStore, call); return keepOutcome(read.file.path, meta.round, true, []); },
      run: async (call) => {
        const { read, meta, name } = await preparedKeep(deps, openStore, call);
        const w = writing(deps, openStore);
        await w.deps.stands.add(meta.id, read.text, { note: read.file.path, reason: "incoming", author: name, round: meta.round, version: meta.version });
        return keepOutcome(read.file.path, meta.round, false, w.written);
      },
    },
    {
      ...common,
      writes: true,
      name: "mark-returned",
      description: "After a take-over, write what the other side changed without marking it, compared with the last outgoing stand, into the note as suggestions of sender=. Refused when the note changed since it arrived.",
      params: [{ name: "sender", value: "<name>", description: "Who made the changes.", required: true }],
      preview: async (call) => { const m = await preparedReturned(deps, openStore, call); return returnedOutcome(m.read.file.path, m.sender, m.changed, true); },
      run: async (call) => {
        const m = await preparedReturned(deps, openStore, call);
        if (!m.changed) return returnedOutcome(m.read.file.path, m.sender, false, false);
        const w = writing(deps, openStore);
        await w.deps.stands.add(m.meta.id, m.read.text, { note: m.read.file.path, reason: "manual", author: m.name, round: m.meta.round, version: m.meta.version, custom: t("stand.beforeReturned") });
        const out = await markReturned(w.deps, m.read.doc, m.baseBody, m.sender, m.meta.round, m.read.text);
        if (!out.ok) throw markRefusal(m.read.file.path, out.reason);
        return writtenOutcome(w, m.read.file.path, returnedOutcome(m.read.file.path, m.sender, true, false).summary, { sender: m.sender });
      },
    },
  ];
}

async function preparedSend(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<{ read: Read; meta: DocMeta; name: string }> {
  const name = author(deps);
  const read = await readNote(deps, call);
  if (!read.meta) throw notTracked(read.file.path);
  const unmarked = call.values.unmarked;
  if (unmarked !== undefined && unmarked !== "send") throw new CliActionError("usage", "unmarked= knows only send", "Leave it out, or give unmarked=send.");
  const store = openStore(() => {});
  const state = unmarked === undefined ? await unmarkedState({ ...deps, stands: store }, read.text, read.meta) : "clean";
  if (state !== "clean") {
    const why = state === "unmarked" ? "has changes that are not marked as suggestions" : "has no stand to compare with, so unmarked changes cannot be found";
    throw new CliActionError("refused", `${read.file.path} ${why}; nothing was written`, "Mark them first (diachronic:mark-changes), or give unmarked=send.");
  }
  await refuseFirstFolder(deps, store, "Save the first stand in the app; after that the command line can send.");
  return { read, meta: read.meta, name };
}

/** Where the copy goes: the name of the note, numbered when a copy of another document already has it. */
async function exportPath(call: CliCall, file: TFile, id: string): Promise<string> {
  const adapter = call.app.vault.adapter;
  for (let n = 1; ; n++) {
    const path = `${EXPORT_DIR}/${n === 1 ? file.name : `${file.basename} (${n}).${file.extension}`}`;
    if (!(await adapter.exists(path)) || readDocMeta(await adapter.read(path))?.id === id) return path;
  }
}

const sendOutcome = (file: TFile, copy: string, round: number, preview: boolean): CliOutcome => ({
  summary: `${preview ? "Would send" : "Sent"} ${file.path} back (round ${round}); the copy is ${copy}.`,
  effect: "changed", paths: [file.path, copy], data: { note: file.path, round, copy },
});

async function preparedTakeOver(deps: CommandDeps, openStore: OpenStore, call: CliCall, adopt: boolean) {
  const name = author(deps);
  const read = await readNote(deps, call);
  if (!read.meta) throw notTracked(read.file.path);
  const matches = findNotesById(deps, read.meta.id, read.file);
  if (matches.length > 1) throw new CliActionError("refused", `several notes carry this document id: ${matches.map((f) => f.path).join(", ")}; nothing was written`, "Move or delete the extra copies.");
  const known = matches[0];
  let target: TFile;
  if (adopt) {
    if (known) throw new CliActionError("refused", `${known.path} already carries this document id; nothing was written`, "Use diachronic:take-over.");
    const into = call.values.into ?? "";
    const file = call.app.vault.getFileByPath(into);
    if (!file || file.extension !== "md" || file.path === read.file.path) throw new CliActionError("usage", "into= does not name another note", "Give the path of the note that receives the text.");
    if (readDocMeta(await readText(deps, docFor(call.app, file)))) throw new CliActionError("refused", `${file.path} is tracked under another document id; nothing was written`, "Choose a note that is not tracked.");
    target = file;
  } else {
    if (!known) throw new CliActionError("not-found", `no other note carries the document id of ${read.file.path}`, "Use diachronic:adopt or diachronic:keep-as-new.");
    target = known;
  }
  const store = openStore(() => {});
  await refuseFirstFolder(deps, store, "Save the first stand in the app; after that the command line can take over.");
  const open = docFor(call.app, target);
  const a = await planArrival({ ...deps, stands: store }, target, read.text, adopt, open);
  if (!a) throw notTracked(read.file.path);
  if (!a.plan.ok) {
    const why = {
      "older-round": `${read.file.path} is from an earlier round than ${target.path}`,
      unchanged: `${read.file.path} is unchanged since it was sent`,
      "both-changed": `${target.path} and ${read.file.path} have both changed and cannot be merged (${a.plan.reason === "both-changed" ? a.plan.why : ""})`,
    }[a.plan.reason];
    throw new CliActionError("refused", `${why}; nothing was written`, "Check which file is the returned one, or compare them in the app.");
  }
  // Times of files say little (sync, restore): a hint, never a refusal.
  const hints = [
    ...(a.noOutgoing ? ["no outgoing stand: compared with the latest stand instead"] : []),
    ...(!adopt && (target.stat?.ctime ?? 0) > (read.file.stat?.ctime ?? 0) ? [`${read.file.path} is older than ${target.path}: check that path= names the returned file`] : []),
    ...(a.plan.merged === null ? [] : [`both sides changed: merged, ${a.plan.merged} overlapping passage(s) become suggestions`]),
  ];
  return { read, name, target, open, hints, arrival: { ...a, plan: a.plan } };
}

/** The action throws a file away, so it answers `deleted` and names only that file; the note it wrote stands in `data`. */
const takeOverOutcome = (p: Awaited<ReturnType<typeof preparedTakeOver>>, preview: boolean): CliOutcome => ({
  summary: `${preview ? "Would take" : "Took"} ${p.read.file.path} over into ${p.target.path} (round ${p.arrival.plan.round}); the returned file ${preview ? "would go" : "went"} to the trash.`,
  details: p.hints,
  effect: "deleted", paths: [p.read.file.path], data: { note: p.target.path, from: p.read.file.path, round: p.arrival.plan.round, merged_conflicts: p.arrival.plan.merged },
});

async function doTakeOver(deps: CommandDeps, openStore: OpenStore, call: CliCall, adopt: boolean): Promise<CliOutcome> {
  const p = await preparedTakeOver(deps, openStore, call, adopt);
  const w = writing(deps, openStore);
  const r = await applyTakeOver(w.deps, p.read.file, p.target, p.arrival, p.name, p.open);
  if (!r.ok) throw r.message !== undefined ? notWritten(p.target.path, r.reason) : new CliActionError("refused", `${p.target.path} could not be written (${r.reason}); nothing was written to it`, "Repeat the call.");
  const done = takeOverOutcome(p, false);
  const data = { ...done.data, stands: w.written, stand_notes_failed: w.failedNotes };
  const details = [...p.hints, ...w.failedNotes.map((n) => `the stand note could not be written (the stand is saved): ${n}`)];
  if (!r.kept) return { ...done, details, data };
  return {
    summary: `Took ${p.read.file.path} over into ${p.target.path} (round ${p.arrival.plan.round}); the returned file could not go to the trash (changed meanwhile) and was kept.`,
    details, effect: "changed", paths: [p.target.path, ...w.written], data,
  };
}

async function preparedKeep(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<{ read: Read; meta: DocMeta; name: string }> {
  const name = author(deps);
  const read = await readNote(deps, call);
  if (!read.meta) throw notTracked(read.file.path);
  if (findNotesById(deps, read.meta.id, read.file).length > 0) throw new CliActionError("refused", `another note carries the document id of ${read.file.path}; nothing was written`, "Use diachronic:take-over.");
  const store = openStore(() => {});
  if (!(await incomingMissing(store, read.meta))) throw new CliActionError("refused", `${read.file.path} already has a stand it is compared with (received or sent from here), or a stand file cannot be read; nothing was written`, "List its stands with diachronic:stands.");
  await refuseFirstFolder(deps, store, "Save the first stand in the app; after that the command line can.");
  return { read, meta: read.meta, name };
}

const keepOutcome = (path: string, round: number, preview: boolean, written: string[]): CliOutcome => ({
  summary: `${preview ? "Would keep" : "Keeping"} ${path} as a document of its own (round ${round}).`,
  effect: "created", paths: written.length > 0 ? written : [path], data: { note: path, round },
});

async function preparedReturned(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<{ read: Read; meta: DocMeta; name: string; sender: string; baseBody: string; changed: boolean }> {
  const name = author(deps);
  const sender = (call.values.sender ?? "").replace(/\s+/g, " ").trim();
  if (sender === "") throw new CliActionError("usage", "sender= is empty", "Give the name of the other side.");
  const read = await readNote(deps, call);
  if (!read.meta) throw notTracked(read.file.path);
  const chain = await openStore(() => {}).load(read.meta.id);
  const bodyOf = (s: StoredStand | null): string | null => {
    const r = s ? reconstruct(chain, s.meta.id) : null;
    const split = r && r.ok ? splitDoc(r.text) : null;
    return split && split.ok ? split.parts.body : null;
  };
  const baseBody = bodyOf(findStand(chain, "outgoing"));
  const arrived = bodyOf(findStand(chain, "incoming", read.meta.round));
  if (baseBody === null || arrived === null) throw new CliActionError("refused", `${read.file.path} has no outgoing stand and incoming stand to compare`, "List its stands with diachronic:stands.");
  const current = splitDoc(read.text);
  if (!current.ok) throw unreadableBlock(read.file.path, current.reason);
  const changed = unmarkedChanges(current.parts.body, baseBody);
  // Anything written here since the arrival would be put down to the sender.
  if (changed && !sameNoteText(current.parts.body, arrived)) throw new CliActionError("refused", `${read.file.path} changed since it arrived; nothing was written`, "Mark it by hand in the app.");
  return { read, meta: read.meta, name, sender, baseBody, changed };
}

const returnedOutcome = (path: string, sender: string, changed: boolean, preview: boolean): CliOutcome => (changed
  ? { summary: `${preview ? "Would mark" : "Marked"} the changes in ${path} as suggestions of ${line(sender)}.`, effect: "changed", paths: [path], data: { note: path, sender } }
  : { summary: `${path} has no unmarked changes compared with the last outgoing stand.`, effect: "unchanged", data: { note: path, sender } });

/** The actions of this plugin. `deps` are those of the commands and the view; `openStore` gives each call a store of its own. */
export function diachronicCliActions(deps: CommandDeps, openStore: OpenStore): CliAction[] {
  return [
    {
      name: "changes",
      description: "List the open suggestions and comment threads of one tracked note, as the review view does.",
      writes: false,
      scope: ["path", "file"],
      params: [LIMIT.param],
      run: (call) => listChanges(deps, call),
    },
    {
      name: "stands",
      description: "List the saved stands of one tracked note, newest first.",
      writes: false,
      scope: ["path", "file"],
      params: [LIMIT.param],
      run: (call) => listStands(deps, openStore, call),
    },
    {
      name: "diff",
      description: "Compare a stand of one note word by word with the current text, or with another stand (the older one first).",
      writes: false,
      scope: ["path", "file"],
      params: [
        { name: "stand", value: "<id>", description: "The stand to compare, by its id from diachronic:stands.", required: true },
        { name: "against", value: "<id>", description: "A second stand; without it the current text." },
        LIMIT.param,
      ],
      run: (call) => diffStands(deps, openStore, call),
    },
    {
      name: "hold-incoming",
      description: "Start tracking one note: write the document id and round 1 into its properties and save the first stand, as the command “Hold as incoming” does.",
      writes: true,
      dryRun: true,
      scope: ["path", "file"],
      writesTo: WRITES_TO,
      preview: (call) => previewIncoming(deps, openStore, call),
      run: (call) => doIncoming(deps, openStore, call),
    },
    {
      name: "mark-changes",
      description: "Write what changed in one tracked note since the incoming stand of the round (or the last marking) into it as suggestions, and save that as a stand.",
      writes: true,
      dryRun: true,
      scope: ["path", "file"],
      writesTo: WRITES_TO,
      preview: (call) => previewMarking(deps, openStore, call),
      run: (call) => doMarking(deps, openStore, call),
    },
    {
      name: "save-stand",
      description: "Save the current text of one tracked note as a stand, as the command “Save a stand” does. The note itself stays as it is.",
      writes: true,
      dryRun: true,
      scope: ["path", "file"],
      writesTo: { ...WRITES_TO, description: "A stand under the stand folder of the settings and a stand note under the stand-note folder (status: stand_folder, stand_note_folder)." },
      params: [{ name: "name", value: "<text>", description: "A name for the stand; a named stand is kept as an anchor." }],
      preview: (call) => previewStand(deps, openStore, call),
      run: (call) => doStand(deps, openStore, call),
    },
    decisionAction(deps, "accept"),
    decisionAction(deps, "reject"),
    bulkAction(deps, openStore, "accept"),
    bulkAction(deps, openStore, "reject"),
    {
      name: "restore",
      description: "Put one saved stand back as the text of one tracked note, as the stands tab does after asking; the text as it is now is saved as a stand first, so nothing is lost. The switch overwrite stands for the question of the app.",
      writes: true,
      dryRun: true,
      confirm: "overwrite",
      scope: ["path", "file"],
      writesTo: WRITES_TO,
      params: [{ name: "stand", value: "<id>", description: "The stand to put back, by its id from diachronic:stands.", required: true }],
      preview: (call) => previewRestore(deps, openStore, call),
      run: (call) => doRestore(deps, openStore, call),
    },
    {
      name: "release",
      description: "Release one tracked note: remove the comments and highlights from the text, count the version up and set the status, as the command “Release” does after asking. Refused while changes are open. The text before and the released text are saved as stands. The switch overwrite stands for the question of the app.",
      writes: true,
      dryRun: true,
      confirm: "overwrite",
      scope: ["path", "file"],
      writesTo: WRITES_TO,
      preview: (call) => previewRelease(deps, openStore, call),
      run: (call) => doRelease(deps, openStore, call),
    },
    threadAction(deps, "comment"),
    threadAction(deps, "reply"),
    threadAction(deps, "resolve"),
    threadAction(deps, "reopen"),
    ...exchangeActions(deps, openStore),
  ];
}
