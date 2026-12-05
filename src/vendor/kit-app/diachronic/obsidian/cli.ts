// vendored from obsidian-kit@0.125.0, src/apps/diachronic/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The plugin's actions at the Obsidian CLI (`diachronic:<name>`), under the contract of the kit (`cli-actions`).
// Each action translates parameters into the call the surface makes and the result into an answer; the work itself is in
// `commands.ts`, `stands-panel.ts` and the core. The answers are English and do not go through the plugin's i18n.
import type { TFile } from "obsidian";
import { commitFolderOf } from "../core/commit-note";
import { readDocMeta } from "../core/doc-meta";
import { readReview } from "../core/review";
import { authorSlotOf, toReviewItems } from "../core/review-vm";
import type { DiachronicSettings } from "../core/settings";
import { standInfo } from "../core/stand-plan";
import type { DocMeta } from "../core/types";
import type { CliAction, CliCall } from "../../../kit-obsidian/cli-actions";
import type { ReviewChange, ReviewComment, ReviewItem } from "../../../kit-obsidian/review-list";
import { CliActionError, cliNumberParam, cliStateText, type CliOutcome } from "../../../kit/cli-contract";
import { reconstruct, type StoredStand } from "../../../kit/version-chain";
import {
  incomingStand, loadMarkBase, markedStand, markText, planIncoming, readText, writeIncoming, writeMarks,
  type CommandDeps, type Incoming, type MarkBase,
} from "./commands";
import { docFor, type ActiveDoc } from "./editor-io";
import type { StandPlan, StandStore } from "./stand-store";
import { compareTexts, newestFirst, olderFirst } from "./stands-panel";

/** A store of its own for one call: what it could not read and what it wrote belongs to that call. */
export type OpenStore = (onCommitFailed: (path: string, error: unknown) => void, onWritten?: (path: string) => void) => StandStore;

const LIMIT = { fallback: 50, min: 1, max: 500, whole: true } as const;
const LIMIT_PARAM = { name: "limit", value: "<n>", description: "How many entries the answer lists (1 to 500, default 50)." };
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

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
const line = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 120 ? `${flat.slice(0, 119)}…` : flat;
};

function targetNote(call: CliCall): TFile {
  if (call.target?.kind !== "file") throw new CliActionError("usage", "this action needs one note", "Give path= or file=.");
  const file = call.target.file;
  if (file.extension !== "md") throw new CliActionError("usage", `${file.path} is not a Markdown note`, "Give a note (.md).");
  return file;
}

const unreadableBlock = (path: string, reason: string): CliActionError =>
  new CliActionError("refused", `the Diachronic block at the end of ${path} cannot be read (${reason}); nothing was written`, "Repair the block in the note first.");

const notTracked = (path: string): CliActionError =>
  new CliActionError("refused", `${path} is not tracked: it has no diachronic-id`, "Hold it as incoming first (diachronic:hold-incoming).");

interface Read { file: TFile; doc: ActiveDoc; text: string; meta: DocMeta | null }

async function readNote(deps: CommandDeps, call: CliCall): Promise<Read> {
  const file = targetNote(call);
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

async function listChanges(deps: CommandDeps, call: CliCall): Promise<CliOutcome> {
  const limit = cliNumberParam(call.values, "limit", LIMIT);
  const { file, text, meta } = await readNote(deps, call);
  if (!meta) throw notTracked(file.path);
  const model = readReview(text);
  if ("error" in model) throw unreadableBlock(file.path, model.error);
  const items = toReviewItems(model, text, {
    radius: RADIUS, when: (iso) => iso, colorByAuthor: false, slotOf: (a) => authorSlotOf(a, meta), unknownAuthor: "Unknown",
  }).filter(isItem);
  const changes = items.filter((i) => i.kind === "change" && i.stale !== true).length;
  const threads = items.filter((i) => i.kind === "comment").length;
  const shown = items.slice(0, limit);
  return {
    summary: `${file.path}: ${plural(changes, "open change")}, ${plural(threads, "comment thread")} (round ${meta.round}).`,
    details: [...shown.map(itemLine), ...(items.length > shown.length ? [`${items.length - shown.length} more; raise limit=.`] : [])],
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
  const limit = cliNumberParam(call.values, "limit", LIMIT);
  const { file, meta } = await readNote(deps, call);
  if (!meta) throw notTracked(file.path);
  const loaded = await loadChain(openStore, meta.id);
  const sorted = newestFirst(loaded.chain);
  const shown = sorted.slice(0, limit);
  return {
    summary: `${file.path}: ${plural(sorted.length, "stand")} (round ${meta.round}).`,
    details: [
      ...shown.map((s) => `${s.meta.id}: ${line(s.meta.name ?? s.meta.id)} (${line(s.meta.author)}, ${s.meta.time})`),
      ...(sorted.length > shown.length ? [`${sorted.length - shown.length} older; raise limit=.`] : []),
      ...problemLines(loaded),
    ],
    effect: "none",
    data: { note: file.path, round: meta.round, total: sorted.length, stands: shown.map(standData), skipped: loaded.skipped, altered: loaded.altered },
  };
}

async function diffStands(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const limit = cliNumberParam(call.values, "limit", LIMIT);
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
  const shown = changed.slice(0, limit);
  const name = (id: string): string => find(id).meta.name ?? id;
  const inserted = changed.filter((s) => s.kind === "ins").length;
  const deleted = changed.length - inserted;
  return {
    summary: `${file.path}: from "${line(name(from))}" to ${to === null ? "the current text" : `"${line(name(to))}"`}: ${plural(inserted, "insertion")}, ${plural(deleted, "deletion")}${d.exact ? "" : " (approximate)"}.`,
    details: [...shown.map((s) => `${s.kind}: ${line(s.text)}`), ...(changed.length > shown.length ? [`${changed.length - shown.length} more; raise limit=.`] : []), ...problemLines(loaded)],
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
  return { new_stand_in: plan.folder, new_stand_note_in: plan.commitFolder, rewritten_stands: plan.rewrites };
}

const PLANNED_NOTE = (plan: StandPlan): string =>
  `A new stand goes to ${plan.folder} and a stand note to ${plan.commitFolder ?? "(none)"}; their random names are known after the run.`;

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

/** Everything both halves of `hold-incoming` check before anything is written. */
async function preparedIncoming(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<{ read: Read; name: string; plan: StandPlan }> {
  const name = author(deps);
  const read = await readNote(deps, call);
  const planned = planIncoming(read.text, "new-document", name);
  if (!planned.ok) throw incomingRefusal(read.file.path, planned);
  const store = openStore(() => {});
  // The first stand folder makes the app ask whether to exclude it from search. A command line cannot be asked, and must not use up the question.
  if (!deps.settings().exclusionOffered && !(await store.hasRoot())) {
    throw new CliActionError("refused", "this would create the stand folder for the first time, and the app then asks a question", "Hold the first note as incoming in the app; after that the command line can.");
  }
  const plan = await store.plan("new-document", planned.text, incomingStand(read.file.path, name));
  return { read, name, plan };
}

async function previewIncoming(deps: CommandDeps, openStore: OpenStore, call: CliCall): Promise<CliOutcome> {
  const { read, plan } = await preparedIncoming(deps, openStore, call);
  // The document id is made when it is written, so the folder of its stands is named only up to the stand folder.
  const folder = plan.folder.slice(0, plan.folder.lastIndexOf("/"));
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
    summary: `Would write ${plural(m.count, "suggestion")} into ${path} (round ${m.base.meta.round}).`,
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
  return writtenOutcome(w, path, `Wrote ${plural(r.count, "suggestion")} into ${path} (round ${m.base.meta.round}).`, { round: m.base.meta.round, new_suggestions: r.count, exact: m.exact });
}

const WRITES_TO = {
  description: "Besides the note: a stand under the stand folder of the settings and a stand note under the stand-note folder (status: stand_folder, stand_note_folder).",
  state: "stand_folder",
};

/** The actions of this plugin. `deps` are those of the commands and the view; `openStore` gives each call a store of its own. */
export function diachronicCliActions(deps: CommandDeps, openStore: OpenStore): CliAction[] {
  return [
    {
      name: "changes",
      description: "List the open suggestions and comment threads of one tracked note, as the review view does.",
      writes: false,
      scope: ["path", "file"],
      params: [LIMIT_PARAM],
      run: (call) => listChanges(deps, call),
    },
    {
      name: "stands",
      description: "List the saved stands of one tracked note, newest first.",
      writes: false,
      scope: ["path", "file"],
      params: [LIMIT_PARAM],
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
        LIMIT_PARAM,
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
  ];
}
