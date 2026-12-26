import assert from "node:assert/strict";
import { beforeEach, onTestFinished, test, vi } from "vitest";
import type { AreaMoves } from "@shared/folderMove/pathMap";
import type { PathPair } from "@shared/folderMove/textPaths";
import type { FolderMovePaths } from "@shared/folderMove/types";
import { readSetting, type Setting, type SettingFamily } from "@/foundation/ui/storage";
import { publishServerOpen } from "@/foundation/ui/api/events";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { applyFolderMoves, followFolderMoves, moveStored } from "@/features/folderMove/ui/storageMove";
import { STORAGE_RULES } from "@/features/folderMove/ui/storageRules";
import { STORAGE_GROUPS } from "./storage";

const { local, session } = installMemoryStorage();
beforeEach(() => {
  local.clear();
  session.clear();
});

const PAIRS: PathPair[] = [
  ["タスク", "_tasks"],
  ["タスク/0001_a", "_tasks/0001_a"],
  ["タスク/0001_a/a.md", "_tasks/0001_a/_spec/a.md"],
  ["タスク/0001_a/設計", "_tasks/0001_a/_design"],
  ["タスク/0001_a/設計/設計.md", "_tasks/0001_a/_design/design.md"],
];
const moves: AreaMoves = {
  renames: [
    ["タスク/0001_a/設計/設計.md", "タスク/0001_a/設計/design.md"],
    ["タスク/0001_a/設計", "タスク/0001_a/_design"],
    ["タスク", "_tasks"],
  ],
  kept: [],
};
const DATA: FolderMovePaths = {
  projects: [{ id: 3, mark: "済み", chat_ids: [12], areas: [{ area: "notes", roots: ["/n/p"], moves, pairs: PAIRS }] }],
  note_hashes: [
    ["前", "途中"],
    ["途中", "後"],
  ],
};

const OLD = "タスク/0001_a/設計/設計.md";
const NOW = "_tasks/0001_a/_design/design.md";
const note = (path: string) => ({ id: "x", kind: "note", name: "設計", mime: "text/markdown", size: 1, note: path, taken_at: "t" });

const put = (key: string, value: unknown, area = local) => area.setItem(`kickoff:${key}`, typeof value === "string" ? value : JSON.stringify(value));
const get = (key: string, area = local) => area.getItem(`kickoff:${key}`);

test("付け替える保存は、どれも本当にある（名前を変えたら、この表も直す）", () => {
  for (const { group, name, id } of STORAGE_RULES) {
    const setting = STORAGE_GROUPS.find((g) => g.namespace === group)?.settings[name];
    assert.ok(setting, `${group}.${name}`);
    if (id) assert.equal(typeof setting, "function", `${group}.${name}`);
  }
});

test("保存した前のパスが、いまのパスになる。もう一度当てても変わらない。引っ越していないプロジェクトのものは変えない", () => {
  put("notes:selected:3", OLD);
  put("notes:selected:4", OLD);
  put("notes:open-folders:3", ["タスク", "タスク/0001_a/設計", "メモ"]);
  put(`notes:draft:3:${OLD}`, { text: `${OLD} を書いている`, hash: "前" });
  put(`notes:chat-start-draft:3:${OLD}`, `${OLD} を直して`);
  put("composer:draft:12", `${OLD} と /n/p/${OLD}`);
  put("composer:draft:13", `${OLD} と /n/p/${OLD}`);
  put("composer:attachments:12", [note(OLD)]);
  put("subagents:tell-attachments:12:a", [note(OLD)]);
  put("composer:new-chat-drafts", [{ key: "new:1", projectId: 3, text: OLD, attachments: [note(OLD)] }, { key: "new:2", projectId: 4, text: OLD }]);
  put("palette:opened", [{ kind: "note", id: `notes:${OLD}`, projectId: 3, at: 1, weight: 1 }]);
  put("palette:picks", [{ query: "せっけい", key: JSON.stringify(["note", 3, `notes:${OLD}`, null]), at: 1, weight: 1 }]);
  put("tasks:prompt-draft:3:design", JSON.stringify("設計/設計.md に書く"));
  put("snippets:form-draft:new:3", { label: "", text: OLD, scope: null });
  put("snippets:form-draft:7", { label: "", text: `/n/p/${OLD}`, scope: null });
  put("panel:popout-window-tabs", [{ kind: "note", key: `note:3:${OLD}`, projectId: 3, path: OLD }], session);
  put(`files:draft:3::docs/${OLD}`, { text: OLD, hash: "前" });

  assert.equal(moveStored(STORAGE_GROUPS, DATA), true);
  assert.equal(get("notes:selected:3"), NOW);
  assert.equal(get("notes:selected:4"), OLD);
  assert.deepEqual(JSON.parse(get("notes:open-folders:3")!), ["_tasks", "_tasks/0001_a/_design", "メモ"]);
  assert.equal(get(`notes:draft:3:${OLD}`), null);
  assert.deepEqual(JSON.parse(get(`notes:draft:3:${NOW}`)!), { text: `${OLD} を書いている`, hash: "後" });
  assert.equal(get(`notes:chat-start-draft:3:${NOW}`), `${NOW} を直して`);
  assert.equal(get("composer:draft:12"), `${NOW} と /n/p/${NOW}`);
  assert.equal(get("composer:draft:13"), `${OLD} と /n/p/${NOW}`);
  assert.deepEqual(JSON.parse(get("composer:attachments:12")!), [note(NOW)]);
  assert.deepEqual(JSON.parse(get("subagents:tell-attachments:12:a")!), [note(NOW)]);
  const drafts = JSON.parse(get("composer:new-chat-drafts")!) as { text: string; attachments?: unknown[] }[];
  assert.deepEqual([drafts[0].text, drafts[0].attachments, drafts[1].text], [NOW, [note(NOW)], OLD]);
  assert.match(get("palette:opened")!, /"notes:_tasks\/0001_a\/_design\/design\.md"/);
  assert.equal((JSON.parse(get("palette:picks")!) as { key: string }[])[0].key, JSON.stringify(["note", 3, `notes:${NOW}`, null]));
  assert.equal(JSON.parse(get("tasks:prompt-draft:3:design")!), "_design/design.md に書く");
  assert.equal((JSON.parse(get("snippets:form-draft:new:3")!) as { text: string }).text, NOW);
  assert.equal((JSON.parse(get("snippets:form-draft:7")!) as { text: string }).text, `/n/p/${NOW}`);
  assert.deepEqual(JSON.parse(get("panel:popout-window-tabs", session)!), [{ kind: "note", key: `note:3:${NOW}`, projectId: 3, path: NOW }]);
  assert.deepEqual(JSON.parse(get(`files:draft:3::docs/${NOW}`)!), { text: OLD, hash: "前" });
  assert.equal(moveStored(STORAGE_GROUPS, DATA), false);
});

test("新しいパスにもう書きかけがあれば、どちらも残す。容量が足りなくても、書きかけを失わない", () => {
  put(`notes:draft:3:${OLD}`, { text: "前の", hash: "h" });
  put(`notes:draft:3:${NOW}`, { text: "いまの", hash: "h" });
  assert.equal(moveStored(STORAGE_GROUPS, DATA), false);
  assert.match(get(`notes:draft:3:${NOW}`)!, /いまの/);
  assert.match(get(`notes:draft:3:${OLD}`)!, /前の/);

  local.clear();
  put(`notes:draft:3:${OLD}`, { text: "前の", hash: "h" });
  // 前のものを消すまで、新しいキーを書けない
  const full = vi.spyOn(local, "setItem").mockImplementation((key: string, value: string) => {
    if (local.length > 0) throw new Error("QuotaExceededError");
    full.mockRestore();
    local.setItem(key, value);
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  moveStored(STORAGE_GROUPS, DATA);
  assert.match(get(`notes:draft:3:${NOW}`)!, /前の/);
  assert.equal(get(`notes:draft:3:${OLD}`), null);
});

/** 引っ越しのルートの答え（gate を渡せば、済むまで答えない） */
function serve(gate: Promise<void> = Promise.resolve(), marks: { now: Record<string, string> } = { now: { 3: "済み" } }): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", (async (input: string | URL | Request) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
    asked.push(pathname);
    await gate;
    return new Response(JSON.stringify(pathname.endsWith("/marks") ? marks.now : { ...DATA, projects: DATA.projects.filter((p) => marks.now[p.id]).map((p) => ({ ...p, mark: marks.now[p.id] })) }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch);
  return asked;
}

test("付け替えは印が変わったときだけ。同じ印なら、パスを読まない", async () => {
  const asked = serve();
  put("notes:selected:3", OLD);
  await applyFolderMoves(STORAGE_GROUPS);
  assert.equal(get("notes:selected:3"), NOW);
  assert.deepEqual(asked, ["/api/folder-move/marks", "/api/folder-move/paths"]);
  await applyFolderMoves(STORAGE_GROUPS);
  assert.equal(asked.length, 3);
});

test("新しいウィンドウでは、付け替えるものがなければ印だけを覚え、引っ越したあとに書いた localStorage の文にも当てない", async () => {
  const asked = serve();
  await applyFolderMoves(STORAGE_GROUPS);
  put("composer:draft:12", `前は ${OLD}`);
  session.clear();
  await applyFolderMoves(STORAGE_GROUPS);
  assert.deepEqual([get("composer:draft:12"), asked.filter((p) => p.endsWith("/paths"))], [`前は ${OLD}`, []]);
  // 前から開いていたウィンドウの分は、このウィンドウの保存だけを直す
  session.clear();
  put("panel:popout-window-tabs", [{ kind: "note", key: `note:3:${OLD}`, projectId: 3, path: OLD }], session);
  await applyFolderMoves(STORAGE_GROUPS);
  assert.deepEqual(JSON.parse(get("panel:popout-window-tabs", session)!), [{ kind: "note", key: `note:3:${NOW}`, projectId: 3, path: NOW }]);
  assert.equal(get("composer:draft:12"), `前は ${OLD}`);
});

test("印が変わっていないプロジェクトの文は変えない。指紋は、どのプロジェクトのものも直す", async () => {
  const marks = { now: { 3: "済み" } as Record<string, string> };
  serve(undefined, marks);
  await applyFolderMoves(STORAGE_GROUPS);
  put("composer:draft:12", `前は ${OLD}`);
  put("notes:draft:3:メモ.md", { text: "書きかけ", hash: "前" });
  marks.now = { 3: "済み", 4: "あとから" };
  DATA.projects.push({ id: 4, mark: "", chat_ids: [], areas: [] });
  onTestFinished(() => void DATA.projects.pop());
  await applyFolderMoves(STORAGE_GROUPS);
  assert.equal(get("composer:draft:12"), `前は ${OLD}`);
  assert.deepEqual(JSON.parse(get("notes:draft:3:メモ.md")!), { text: "書きかけ", hash: "後" });
});

test("つなぎ直したときに印が変わっていれば、読み込み直す。変わっていない・読み込んだときの印が分からないなら、何もしない", async () => {
  const marks = { now: {} as Record<string, string> };
  const asked = serve(undefined, marks);
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  followFolderMoves(null)();
  onTestFinished(followFolderMoves(await applyFolderMoves(STORAGE_GROUPS)));
  publishServerOpen();
  await vi.waitFor(() => assert.equal(asked.length, 2));
  marks.now = { 3: "済み" };
  publishServerOpen();
  await vi.waitFor(() => assert.equal(reload.mock.calls.length, 1));
});

test("答えが遅ければ先に進み、あとで付け替えたら読み込み直す", async () => {
  let open = () => {};
  serve(new Promise<void>((resolve) => (open = resolve)));
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  put("notes:selected:3", OLD);
  await applyFolderMoves(STORAGE_GROUPS, { timeoutMs: 1 });
  assert.equal(get("notes:selected:3"), OLD);
  open();
  await vi.waitFor(() => assert.equal(reload.mock.calls.length, 1));
  const selected = STORAGE_GROUPS.find((g) => g.namespace === "notes")!.settings.selected as SettingFamily<unknown>;
  assert.equal(readSetting(selected(3) as Setting<unknown>), NOW);
});
