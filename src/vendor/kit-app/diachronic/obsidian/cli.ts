// vendored from obsidian-kit@0.161.0, src/apps/diachronic/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The plugin's actions at the Obsidian CLI (`diachronic:<name>`), under the contract of the kit (`cli-actions`).
// Each action translates parameters into the call the surface makes and the result into an answer; the work itself is in
// `commands.ts`, `stands-panel.ts` and the core. The answers are English and do not go through the plugin's i18n.
import type { TFile } from "obsidian";
import { commitFolderOf } from "../core/commit-note";
import { readDocMeta } from "../core/doc-meta";
import { authorSlotOf, diachronicReview } from "../core/review";
import type { DiachronicSettings } from "../core/settings";
import { prepareRelease } from "../core/release";
import { standInfo } from "../core/stand-plan";
import type { DocMeta } from "../core/types";
import { cliTargetNote, type CliAction, type CliCall } from "../../../kit-obsidian/cli-actions";
import { noteReviewSource } from "../../../kit-obsidian/critic-review-panel";
import type { ReviewChange, ReviewComment, ReviewItem } from "../../../kit-obsidian/review-list";
import { CliActionError, cliCount, cliLimit, cliShown, cliStateText, type CliOutcome } from "../../../kit/cli-contract";
import { reconstruct, type StoredStand } from "../../../kit/version-chain";
import { t } from "../../../kit/i18n";
import { visibleLine } from "../../../kit/visible-line";
import {
  incomingStand, loadMarkBase, manualStand, markedStand, markText, planIncoming, readText, writeIncoming, writeMarks,
  type CommandDeps, type Incoming, type MarkBase,
} from "./commands";
import { docFor, writeDoc, type ActiveDoc } from "./editor-io";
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

function incomingRefusal(path: string, r: Extract<Incoming, { ok: false }>): CliActionError {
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
  const base = await loadMarkBase(openStore(() => {}), read.meta);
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
  if (!out.ok) throw refused ?? new CliActionError("refused", `${file.path} could not be written (${out.reason}); nothing was written`, "Open the note and try again.");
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
  if (current !== read.text) throw moved();
  await w.deps.stands.add(meta.id, current, beforeStand(path, name, meta, t("stand.beforeRestore")));
  // The stand holds `current`: only that text may be replaced.
  let stale = false;
  const out = await writeDoc(call.app, read.doc, (text) => (text === current ? { ok: true, text: old } : (stale = true, { ok: false, reason: "stale" })));
  if (stale) throw moved();
  if (!out.ok) throw new CliActionError("refused", `${path} could not be written (${out.reason}); nothing was written`, "Open the note and try again.");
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
  if (!out.ok) throw refused ?? new CliActionError("refused", `${path} could not be written (${out.reason}); nothing was written`, "Open the note and try again.");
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
function threadEdited(deps: CommandDeps, text: string, path: string, id: string, op: ThreadOp, body: string): string {
  // A thread typed by hand is known by its position only, which moves with every edit before it; the command line refuses it as it does for a decision.
  if (isForeignReviewId(id)) throw new CliActionError("refused", `"${id}" in ${path} is a comment typed by hand, known only by its position; nothing was written`, "Use the review view.");
  const meta = readDocMeta(text);
  if (!meta) throw notTracked(path);
  const model = diachronicReview.readReview(text);
  if ("error" in model) throw unreadableBlock(path, model.error);
  const time = deps.now().toISOString();
  const input = { author: author(deps), time, round: meta.round, body, newId: deps.newId };
  const r = op === "comment" ? diachronicReview.addComment(text, { entryId: id }, input)
    : op === "reply" ? diachronicReview.reply(text, id, input)
      : diachronicReview.setResolved(text, id, op === "resolve", { time, round: meta.round, newId: deps.newId, unknownAuthor: "Unknown" });
  if (!r.ok) {
    if (r.reason === "not-found") throw new CliActionError("not-found", `${path} has no ${op === "comment" ? "change or comment" : "comment thread"} "${id}"`, "List them with diachronic:changes.");
    throw new CliActionError("refused", `the ${op} on "${id}" in ${path} was not written (${r.reason}); nothing was written`, "Open the note and look at the passage.");
  }
  return r.text;
}

async function prepareThread(deps: CommandDeps, call: CliCall, op: ThreadOp): Promise<{ read: Read; id: string; body: string }> {
  const id = call.values.id ?? "";
  const body = (call.values.comment ?? "").trim();
  if ((op === "comment" || op === "reply") && body === "") throw new CliActionError("usage", "comment= is empty", "Give the words of the comment.");
  const read = await readNote(deps, call);
  threadEdited(deps, read.text, read.file.path, id, op, body);
  return { read, id, body };
}

const threadOutcome = (path: string, id: string, op: ThreadOp, preview: boolean): CliOutcome =>
  ({ summary: `${THREAD_DONE[op][preview ? 0 : 1]} [${id}] in ${path}.`, effect: "changed", paths: [path], data: { note: path, id, action: op } });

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
      { name: "id", value: "<id>", description: op === "comment" ? "The change or comment to put the comment behind, by its id from diachronic:changes." : "The comment thread, by its id from diachronic:changes. A thread typed by hand (id “foreign:…”) is known by its position only and is handled in the review view.", required: true },
      ...(words ? [{ name: "comment", value: "<text>", description: "The words of the comment.", required: true }] : []),
    ],
    preview: async (call) => { const { read, id } = await prepareThread(deps, call, op); return threadOutcome(read.file.path, id, op, true); },
    run: async (call) => {
      const { read, id, body } = await prepareThread(deps, call, op);
      await throughSource(deps, call, read.file, (text) => threadEdited(deps, text, read.file.path, id, op, body));
      return threadOutcome(read.file.path, id, op, false);
    },
  };
};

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
  ];
}
