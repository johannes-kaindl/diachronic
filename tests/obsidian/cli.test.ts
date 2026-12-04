// The plugin's commands at the Obsidian CLI, wired through the real `onload` against the kit mock (`runCli` stands in for the
// CLI). The vault is invented and lives in memory. What only the real CLI can show is not claimed here.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownView, Notice, Plugin, TFile, TFolder, makeFakeApp, runCli } from "../vendor/kit/obsidian-mock";
import DiachronicPlugin from "../../src/main";
import { commitFolderOf } from "../../src/core/commit-note";
import { cliState, diachronicCliActions } from "../../src/obsidian/cli";
import { DEFAULT_SETTINGS } from "../../src/core/settings";
import { registerCliActions } from "../../src/vendor/kit-obsidian/cli-actions";
import { validateCliEnvelope, validateCliStatus } from "../../src/vendor/kit/cli-contract";
import { editorWith } from "./helpers";

const COMMANDS = ["status", "changes", "stands", "diff", "hold-incoming", "mark-changes"].map((n) => `diachronic:${n}`);
const MANIFEST = { id: "diachronic", name: "Diachronic", version: "9.9.9" };
const LETTER = "Dear all,\n\nwe would like to say that it works.\n\nPlease answer by Friday.\n";

/** An in-memory vault: notes and stand files in one map, every write recorded. */
function vault(notes: Record<string, string>) {
  const app = makeFakeApp();
  const files = new Map<string, string>(Object.entries(notes));
  const dirs = new Set<string>();
  const writes: string[] = [];
  const cache = new Map<string, TFile>();
  const fileAt = (p: string): TFile => { const known = cache.get(p) ?? new TFile(p); cache.set(p, known); return known; };
  const isDir = (p: string): boolean => dirs.has(p) || [...files.keys()].some((f) => f.startsWith(`${p}/`));
  app.vault.getAbstractFileByPath.mockImplementation((p: string) => (files.has(p) ? fileAt(p) : isDir(p) ? new TFolder(p) : null));
  app.vault.getFiles.mockImplementation(() => [...files.keys()].map(fileAt));
  app.vault.getMarkdownFiles.mockImplementation(() => [...files.keys()].filter((p) => p.endsWith(".md")).map(fileAt));
  app.vault.read.mockImplementation(async (f: TFile) => files.get(f.path) ?? "");
  app.vault.process = vi.fn(async (f: TFile, change: (t: string) => string) => {
    const before = files.get(f.path) ?? "";
    const next = change(before);
    if (next !== before) { files.set(f.path, next); writes.push(`process ${f.path}`); }
    return next;
  });
  app.vault.adapter.exists.mockImplementation(async (p: string) => files.has(p) || isDir(p));
  app.vault.adapter.mkdir.mockImplementation(async (p: string) => { dirs.add(p); writes.push(`mkdir ${p}`); });
  app.vault.adapter.write.mockImplementation(async (p: string, data: string) => { files.set(p, data); writes.push(`write ${p}`); });
  app.vault.adapter.read.mockImplementation(async (p: string) => files.get(p) ?? "");
  app.vault.adapter.list = async (dir: string) => ({ files: [...files.keys()].filter((f) => f.startsWith(`${dir}/`) && !f.slice(dir.length + 1).includes("/")), folders: [] });
  app.metadataCache.getFirstLinkpathDest.mockImplementation((name: string) => (files.has(`${name}.md`) ? fileAt(`${name}.md`) : null));
  return { app, files, writes, fileAt };
}

async function load(settings: Record<string, unknown> = {}, notes: Record<string, string> = { "Letter.md": LETTER, "Other.md": "Other.\n" }) {
  const v = vault(notes);
  const plugin = new DiachronicPlugin(v.app as never, MANIFEST as never);
  const mock = plugin as unknown as Plugin;
  await mock.saveData({ authorName: "Ada", exclusionOffered: true, ...settings });
  const saved = vi.spyOn(mock, "saveData");
  await plugin.onload();
  return { ...v, plugin, mock, saved };
}

type Answer = Record<string, any>;

/** Moves the clock on: stands saved in the same millisecond have no order. */
const later = (): void => { vi.setSystemTime(Date.now() + 60_000); };

async function json(plugin: unknown, action: string, params: Record<string, string> = {}): Promise<Answer> {
  later();
  const out = await runCli(plugin, `diachronic:${action}`, { ...params, format: "json" });
  const parsed: unknown = JSON.parse(out);
  expect(validateCliEnvelope(parsed), out).toEqual([]);
  return parsed as Answer;
}

const snapshot = (files: Map<string, string>): string => JSON.stringify([...files].sort());
const code = (a: Answer): unknown => (a.ok === false ? a.error.code : "ok");

/** A tracked note with its incoming stand, then reworked from outside. */
async function reworked(settings: Record<string, unknown> = {}) {
  const l = await load(settings);
  const held = await json(l.plugin, "hold-incoming", { path: "Letter.md" });
  l.files.set("Letter.md", (l.files.get("Letter.md") ?? "").replace("would like to", "want to").replace(" by Friday", ""));
  return { ...l, held };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 9, 18, 10, 0, 0) });
  (Plugin.prototype as unknown as { registerEditorExtension: () => void }).registerEditorExtension = () => {};
});
afterEach(() => { vi.useRealTimers(); });

describe("registration", () => {
  it("registers the status command and the five actions without a defect", async () => {
    const l = await load();
    expect(Object.keys(l.mock.cliHandlers)).toEqual(COMMANDS);
    const probe = new Plugin(makeFakeApp(), MANIFEST);
    const registered = registerCliActions(probe as never, diachronicCliActions({} as never, () => ({}) as never), { state: () => cliState(DEFAULT_SETTINGS) });
    expect(registered.defects).toEqual([]);
    expect(registered.commands).toEqual(COMMANDS);
  });

  it("loads on an app without registerCliHandler", async () => {
    const proto = Plugin.prototype as unknown as { registerCliHandler: unknown };
    const real = proto.registerCliHandler;
    proto.registerCliHandler = undefined;
    try {
      const l = await load();
      expect(l.mock.commands).toHaveLength(10);
    } finally { proto.registerCliHandler = real; }
  });

  it("shows settings and switches in the status, never the name of the author", async () => {
    const l = await load({ authorName: "Ada Lovelace", standFolder: "Archive/Stands" });
    const a = await json(l.plugin, "status");
    expect(validateCliStatus(a as never)).toEqual([]);
    expect(a.data.state).toEqual({ author_set: true, stand_folder: "Archive/Stands", stand_note_folder: commitFolderOf("Archive/Stands", ""), hide_stand_folder: true, color_by_author: false, exclusion_offered: true });
    expect(JSON.stringify(a)).not.toContain("Lovelace");
  });
});

describe("hold-incoming", () => {
  it("dry run writes nothing; the run names every file it wrote", async () => {
    const l = await load();
    const before = snapshot(l.files);
    const dry = await json(l.plugin, "hold-incoming", { path: "Letter.md", "dry-run": "true" });
    expect(dry).toMatchObject({ ok: true, dry_run: true, planned: { effect: "changed", paths: ["Letter.md"] }, data: { round: 1, new_stand_in: "Diachronic", new_stand_note_in: "Stand notes" } });
    expect(snapshot(l.files)).toBe(before);
    expect(l.writes).toEqual([]);

    const done = await json(l.plugin, "hold-incoming", { path: "Letter.md" });
    expect(done).toMatchObject({ ok: true, effect: "changed", data: { round: 1, stand_notes_failed: [] } });
    const written = l.writes.filter((w) => !w.startsWith("mkdir")).map((w) => w.slice(w.indexOf(" ") + 1));
    expect(done.paths).toEqual(written);
    expect(done.paths).toHaveLength(3);
    expect(done.paths[1]).toBe(`Diachronic/${done.data.document_id}/${String(done.paths[1]).split("/")[2]}`);
    expect(l.files.get("Letter.md")).toContain("diachronic-round: 1");
    expect(l.files.get("Other.md")).toBe("Other.\n");
    expect(l.saved).not.toHaveBeenCalled();
  });

  it("refuses a note that is already tracked", async () => {
    const { plugin, files } = await reworked();
    const before = snapshot(files);
    expect(code(await json(plugin, "hold-incoming", { path: "Letter.md" }))).toBe("refused");
    expect(code(await json(plugin, "hold-incoming", { path: "Letter.md", "dry-run": "true" }))).toBe("refused");
    expect(snapshot(files)).toBe(before);
  });

  it("refuses without an author name, and shows neither a notice nor the settings", async () => {
    const l = await load({ authorName: "" });
    const shown = vi.spyOn(Notice.prototype, "setMessage");
    const before = snapshot(l.files);
    for (const params of [{ path: "Letter.md" }, { path: "Letter.md", "dry-run": "true" }] as Array<Record<string, string>>) {
      const a = await json(l.plugin, "hold-incoming", params);
      expect(a.error).toMatchObject({ code: "refused", message: expect.stringContaining("no author name") });
    }
    expect(snapshot(l.files)).toBe(before);
    expect(shown).not.toHaveBeenCalled();
  });

  it("refuses to create the stand folder for the first time while the app still has to ask about it", async () => {
    const l = await load({ exclusionOffered: false });
    const before = snapshot(l.files);
    for (const params of [{ path: "Letter.md" }, { path: "Letter.md", "dry-run": "true" }] as Array<Record<string, string>>) {
      const a = await json(l.plugin, "hold-incoming", params);
      expect(a.error).toMatchObject({ code: "refused", message: expect.stringContaining("first time") });
    }
    expect(snapshot(l.files)).toBe(before);
    expect(l.saved).not.toHaveBeenCalled();
    // with the folder there, no question is due and nothing is refused
    l.files.set("Diachronic/seed/x.md", "x");
    expect((await json(l.plugin, "hold-incoming", { path: "Letter.md" })).ok).toBe(true);
    expect(l.saved).not.toHaveBeenCalled();
  });

  it("refuses a frontmatter block it cannot write, and says so", async () => {
    const l = await load({}, { "Broken.md": "---\ntitle: x\n\nNever closed.\n" });
    expect(code(await json(l.plugin, "hold-incoming", { path: "Broken.md" }))).toBe("refused");
    expect(l.writes).toEqual([]);
  });

  it("names a stand note that could not be written and leaves it out of the paths", async () => {
    const l = await load();
    l.app.vault.adapter.write.mockImplementation(async (p: string, d: string) => { if (p.startsWith("Stand notes/")) throw new Error("disk"); l.files.set(p, d); });
    const a = await json(l.plugin, "hold-incoming", { path: "Letter.md" });
    expect(a.ok).toBe(true);
    expect(a.paths).toHaveLength(2);
    expect(a.data.stand_notes_failed).toHaveLength(1);
  });

  it("writes through the editor when the note is open in editing mode", async () => {
    const l = await load();
    const editor = editorWith(`${LETTER}Typed, not yet saved.\n`);
    const view = Object.assign(new MarkdownView(), { file: l.fileAt("Letter.md"), editor });
    l.app.workspace.getLeavesOfType.mockImplementation((type: string) => (type === "markdown" ? [{ view }] : []));
    const a = await json(l.plugin, "hold-incoming", { path: "Letter.md" });
    expect(a.ok).toBe(true);
    expect(editor.getValue()).toContain("diachronic-id:");
    expect(editor.getValue()).toContain("Typed, not yet saved.");
    expect(l.writes).not.toContain("process Letter.md");
    expect(l.files.get(String(a.paths[1]))).toContain("Typed, not yet saved.");
  });
});

describe("mark-changes", () => {
  it("dry run writes nothing and plans the note; the run writes suggestions and a stand", async () => {
    const { plugin, files, writes } = await reworked();
    const before = snapshot(files);
    writes.length = 0;
    const dry = await json(plugin, "mark-changes", { path: "Letter.md", "dry-run": "true" });
    expect(dry).toMatchObject({ ok: true, dry_run: true, planned: { effect: "changed", paths: ["Letter.md"] }, data: { new_suggestions: 2, round: 1, rewritten_stands: [] } });
    expect(snapshot(files)).toBe(before);
    expect(writes).toEqual([]);

    const done = await json(plugin, "mark-changes", { path: "Letter.md" });
    expect(done).toMatchObject({ ok: true, effect: "changed", data: { new_suggestions: 2, round: 1 } });
    expect(done.paths).toEqual(writes.filter((w) => !w.startsWith("mkdir")).map((w) => w.slice(w.indexOf(" ") + 1)));
    expect(files.get("Letter.md")).toContain("{~~would like~>want~~}");

    const again = await json(plugin, "mark-changes", { path: "Letter.md" });
    expect(again).toMatchObject({ ok: true, effect: "unchanged", data: { new_suggestions: 0 } });
  });

  it("plans the stand it would rewrite, and the run rewrites it", async () => {
    const { plugin, files } = await reworked();
    await json(plugin, "mark-changes", { path: "Letter.md" });
    files.set("Letter.md", (files.get("Letter.md") ?? "").replace("Dear all", "Dear friends"));
    const dry = await json(plugin, "mark-changes", { path: "Letter.md", "dry-run": "true" });
    expect(dry.planned.paths).toHaveLength(2);
    const old = String(dry.planned.paths[1]);
    expect(old).toMatch(/\/r1-marked-/);
    const done = await json(plugin, "mark-changes", { path: "Letter.md" });
    for (const p of dry.planned.paths) expect(done.paths).toContain(p);
    expect(files.get(old)).toContain('"form":"delta"');
  });

  it("two calls at once mark the note once", async () => {
    const { plugin, files } = await reworked();
    const [a, b] = await Promise.all([json(plugin, "mark-changes", { path: "Letter.md" }), json(plugin, "mark-changes", { path: "Letter.md" })]);
    expect([a, b].filter((x) => x.ok && x.effect === "changed")).toHaveLength(1);
    expect([a, b].find((x) => !x.ok)?.error.code).toBe("refused");
    // once in the text; the second occurrence is the quote in the block at the end
    expect(files.get("Letter.md")?.split("%% diachronic:begin")[0]?.match(/\{~~would like/g)).toHaveLength(1);
  });

  it("refuses a note that is not tracked, one without an incoming stand, an unreadable block and a missing name", async () => {
    const l = await load({}, {
      "Plain.md": "Plain.\n",
      "NoStand.md": "---\ndiachronic-id: nostand\ndiachronic-round: 1\n---\nText.\n",
      "Bad.md": "---\ndiachronic-id: bad\n---\nText.\n%% diachronic:begin\nnot json\ndiachronic:end %%\n",
    });
    for (const path of ["Plain.md", "NoStand.md", "Bad.md"]) expect(code(await json(l.plugin, "mark-changes", { path })), path).toBe("refused");
    expect(l.writes).toEqual([]);
    const anonymous = await load({ authorName: "" });
    expect((await json(anonymous.plugin, "mark-changes", { path: "Letter.md" })).error.message).toContain("no author name");
  });
});

describe("changes", () => {
  it("lists the suggestions and comment threads of the note without writing", async () => {
    const { plugin, files, writes } = await reworked();
    await json(plugin, "mark-changes", { path: "Letter.md" });
    files.set("Letter.md", (files.get("Letter.md") ?? "").replace("Dear all,", "{==Dear all==}{>>Bo: too stiff?<<},"));
    writes.length = 0;
    const a = await json(plugin, "changes", { path: "Letter.md" });
    expect(a).toMatchObject({ ok: true, effect: "none", data: { round: 1, status: "in-review", open_changes: 2, comment_threads: 1, total: 3 } });
    expect(a.data.items[0]).toMatchObject({ kind: "comment", resolved: false, anchor: "Dear all", thread: [{ author: "Bo", text: "too stiff?" }] });
    expect(a.data.items[1]).toMatchObject({ kind: "change", change: "substitution", author: "Ada", stale: false, before: expect.stringContaining("would like to"), after: expect.stringContaining("want to") });
    const one = await json(plugin, "changes", { file: "Letter", limit: "1" });
    expect(one.data.items).toHaveLength(1);
    expect(one.data.total).toBe(3);
    const shown = await runCli(plugin, "diachronic:changes", { path: "Letter.md" });
    expect(shown.split("\n")[0]).toBe("Letter.md: 2 open changes, 1 comment thread (round 1).");
    expect(writes).toEqual([]);
  });

  it("answers each kind of wrong call", async () => {
    const l = await load({}, { "Plain.md": "Plain.\n", "pic.png": "", "Bad.md": "---\ndiachronic-id: bad\n---\nx\n%% diachronic:begin\nx\ndiachronic:end %%\n" });
    expect(code(await json(l.plugin, "changes", { path: "Plain.md" }))).toBe("refused");
    expect(code(await json(l.plugin, "changes", { path: "Bad.md" }))).toBe("refused");
    expect(code(await json(l.plugin, "changes", { path: "Nope.md" }))).toBe("not-found");
    expect(code(await json(l.plugin, "changes", { path: "pic.png" }))).toBe("usage");
    expect(code(await json(l.plugin, "changes"))).toBe("usage");
    expect(code(await json(l.plugin, "changes", { path: "Plain.md", bogus: "1" }))).toBe("usage");
    expect(code(await json(l.plugin, "changes", { path: "Plain.md", limit: "0" }))).toBe("usage");
    expect(code(await json(l.plugin, "changes", { path: "Plain.md", vault: "x" }))).toBe("usage");
  });
});

describe("stands and diff", () => {
  it("lists the stands newest first and reports a stand file it cannot read", async () => {
    const { plugin, files, writes, held } = await reworked();
    await json(plugin, "mark-changes", { path: "Letter.md" });
    files.set(`Diachronic/${held.data.document_id}/zz.md`, "not a stand");
    writes.length = 0;
    const a = await json(plugin, "stands", { path: "Letter.md" });
    expect(a).toMatchObject({ ok: true, effect: "none", data: { total: 2, round: 1, skipped: [`Diachronic/${held.data.document_id}/zz.md`], altered: [] } });
    expect(a.data.stands.map((s: Answer) => s.reason)).toEqual(["marked", "incoming"]);
    expect((await json(plugin, "stands", { path: "Letter.md", limit: "1" })).data.stands).toHaveLength(1);
    expect(code(await json(plugin, "stands", { path: "Other.md" }))).toBe("refused");
    expect(writes).toEqual([]);
  });

  it("compares a stand with the current text, and two stands older first", async () => {
    const { plugin, writes } = await reworked();
    await json(plugin, "mark-changes", { path: "Letter.md" });
    const list = await json(plugin, "stands", { path: "Letter.md" });
    const [marked, incoming] = list.data.stands.map((s: Answer) => s.id as string);
    writes.length = 0;
    const now = await json(plugin, "diff", { path: "Letter.md", stand: incoming! });
    expect(now).toMatchObject({ ok: true, effect: "none", data: { from: incoming, to: null, exact: true } });
    expect(now.data.changes).toContainEqual({ kind: "ins", text: "want" });
    const two = await json(plugin, "diff", { path: "Letter.md", stand: marked!, against: incoming! });
    expect(two.data).toMatchObject({ from: incoming, to: marked });
    expect((await json(plugin, "diff", { path: "Letter.md", stand: incoming!, limit: "1" })).data.changes).toHaveLength(1);
    expect(code(await json(plugin, "diff", { path: "Letter.md" }))).toBe("usage");
    expect(code(await json(plugin, "diff", { path: "Letter.md", stand: "nope" }))).toBe("not-found");
    expect(code(await json(plugin, "diff", { path: "Letter.md", stand: incoming!, against: "nope" }))).toBe("not-found");
    expect(code(await json(plugin, "diff", { path: "Letter.md", stand: incoming!, against: incoming! }))).toBe("usage");
    expect(code(await json(plugin, "diff", { path: "Other.md", stand: incoming! }))).toBe("refused");
    expect(writes).toEqual([]);
  });

  it("refuses a stand whose chain is broken", async () => {
    const { plugin, files } = await reworked();
    await json(plugin, "mark-changes", { path: "Letter.md" });
    files.set("Letter.md", (files.get("Letter.md") ?? "").replace("Dear all", "Dear friends"));
    await json(plugin, "mark-changes", { path: "Letter.md" });
    const list = await json(plugin, "stands", { path: "Letter.md" });
    // newest first: the head, then the marked stand that is now a difference against the head
    const [head, older] = list.data.stands.map((s: Answer) => s.id as string);
    files.delete([...files.keys()].find((p) => p.endsWith(`/${head}.md`) && p.startsWith("Diachronic/"))!);
    expect(code(await json(plugin, "diff", { path: "Letter.md", stand: older! }))).toBe("refused");
  });
});
