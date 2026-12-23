import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { makeProject } from "@shared/projects/testing";
import { approvalIndex } from "@shared/chat/stateCounts";
import { ACTIVE_STATES, activeChatGroups, activeChatsEmptyText, type ActiveChatsInput, type ActiveDraft } from "./activeChatGroups";

const alpha = makeProject(1, { name: "alpha" });
const beta = makeProject(2, { name: "beta" });
const draft = (key: string, projectId: number, text = ""): ActiveDraft => ({ key, projectId, text, panel: `kanban:${projectId}` });
// 最近動いた順は 1 → 3 → 2（まとめないときは状態が混ざってもこの順）
const at = (minute: number) => `2026-01-01T00:${String(minute).padStart(2, "0")}:00Z`;
const chats = [
  makeChat(1, { project_id: 1, title: "作業中のもの", status: "running", active_at: at(50) }),
  makeChat(2, { project_id: 1, title: "未読のもの", status: "completed", unread: true, active_at: at(30) }),
  makeChat(3, { project_id: 2, title: "回答待ち", status: "running", active_at: at(40) }),
  makeChat(4, { project_id: 2, title: "既読", status: "completed", active_at: at(20) }),
  makeChat(5, { project_id: 1, title: "しまった", status: "running", archived_at: "2026-01-01T00:00:00Z" }),
];
const base: ActiveChatsInput<ActiveDraft> = {
  chats,
  drafts: [draft("new:1", 1, "書きかけ"), draft("new:2", 2)],
  query: "",
  projects: [alpha, beta],
  projectName: (id) => (id === 1 ? "alpha" : "beta"),
  project: "all",
  shownStates: new Set(ACTIVE_STATES),
  pending: approvalIndex([{ chat_id: 3 }]),
  grouping: "none",
};
const sectionIds = (r: ReturnType<typeof activeChatGroups>) => r.sections.map((s) => [s.key, s.chats.map((c) => c.id)]);

test("activeChatGroups: 下書き → チャット（まとめないなら最近動いた順）に並べ、既読・アーカイブ済みは出さない", () => {
  const r = activeChatGroups(base);
  assert.deepEqual(r.drafts.map((d) => d.key), ["new:1", "new:2"]);
  assert.deepEqual(sectionIds(r), [["all", [1, 3, 2]]]);
  assert.deepEqual(r.items.map((i) => i.key), ["draft:kanban:1:new:1", "draft:kanban:2:new:2", "chat:1", "chat:3", "chat:2"]);
  assert.equal(r.total, 5);
  assert.deepEqual(r.stateCounts, { draft: 2, running: 1, needs_input: 1, unread: 1, failed: 0 });
});

test("activeChatGroups: 失敗は読んだあとも手当てするまで出す。状態の絞り込みの順は 下書き → 作業中 → 回答待ち → 未読 → 失敗", () => {
  assert.deepEqual([...ACTIVE_STATES], ["draft", "running", "needs_input", "unread", "failed"]);
  const failed = [makeChat(6, { project_id: 1, title: "失敗", status: "failed", active_at: at(10) }), makeChat(7, { project_id: 1, title: "確認した失敗", status: "failed", failure_handling: "acknowledged" })];
  const r = activeChatGroups({ ...base, chats: [...chats, ...failed] });
  assert.deepEqual(sectionIds(r), [["all", [1, 3, 2, 6]]]);
  assert.equal(r.stateCounts.failed, 1);
});

test("activeChatGroups: 文字はチャット・下書きの名前とプロジェクト名で絞る", () => {
  const r = activeChatGroups({ ...base, query: "書きかけ" });
  assert.deepEqual(r.items.map((i) => i.key), ["draft:kanban:1:new:1"]);
  assert.deepEqual(r.sections, []);
  assert.deepEqual(activeChatGroups({ ...base, query: "BETA" }).items.map((i) => i.key), ["draft:kanban:2:new:2", "chat:3"]);
});

test("activeChatGroups: タスクのチャットは番号でも絞れる（「0063」でも「63」でも、前にプロジェクトの名前を付けた「alpha 0063」でも）", () => {
  const task = makeChat(8, { project_id: 1, title: "移行", status: "running", task: makeChatTask(63) });
  for (const query of ["0063", "63", "alpha 0063"]) assert.deepEqual(activeChatGroups({ ...base, chats: [...chats, task], query }).items.map((i) => i.key), ["chat:8"]);
});

test("activeChatGroups: プロジェクトで絞ると状態の数もそのプロジェクトの分。選択肢は数のあるプロジェクトと選んでいるもの", () => {
  const r = activeChatGroups({ ...base, project: 2 });
  assert.equal(r.selected, 2);
  assert.deepEqual(r.items.map((i) => i.key), ["draft:kanban:2:new:2", "chat:3"]);
  assert.deepEqual(r.stateCounts, { draft: 1, running: 0, needs_input: 1, unread: 0, failed: 0 });
  // 選択肢の数はプロジェクトで絞る前のもの
  assert.deepEqual(r.options.map((o) => [o.id, o.count]), [[1, 3], [2, 2]]);
});

test("activeChatGroups: 選んでいたプロジェクトが隠れたら「すべて」に戻す", () => {
  const r = activeChatGroups({ ...base, projects: [alpha], project: 2 });
  assert.equal(r.selected, "all");
  assert.deepEqual(r.items.map((i) => i.key), ["draft:kanban:1:new:1", "chat:1", "chat:2"]);
});

test("activeChatGroups: 隠した状態は並べないが、状態の数には入れる", () => {
  const r = activeChatGroups({ ...base, shownStates: new Set(["unread"] as const) });
  assert.deepEqual(sectionIds(r), [["all", [2]]]);
  assert.deepEqual(r.items.map((i) => i.key), ["chat:2"]);
  assert.equal(r.total, 1);
  assert.equal(r.stateCounts.draft, 2);
});

test("activeChatGroups: プロジェクト別なら、下書きはいちばん上のまま、チャットはプロジェクトの並びの順に分ける", () => {
  // projects の並び（サイドバーの並び）で、beta を先にする
  const r = activeChatGroups({ ...base, projects: [beta, alpha], grouping: "project" });
  assert.equal(r.grouping, "project");
  assert.deepEqual(sectionIds(r), [
    ["p2", [3]],
    ["p1", [1, 2]],
  ]);
  assert.deepEqual(r.items.map((i) => i.key), ["draft:kanban:1:new:1", "draft:kanban:2:new:2", "chat:3", "chat:1", "chat:2"]);
  // 状態の数・選択肢はまとめ方で変わらない
  assert.deepEqual(r.stateCounts, activeChatGroups({ ...base, projects: [beta, alpha] }).stateCounts);
});

test("activeChatGroups: プロジェクト別でも、1 つのプロジェクトに絞ったらまとめない", () => {
  const r = activeChatGroups({ ...base, project: 1, grouping: "project" });
  assert.equal(r.grouping, "none");
  assert.equal(r.multiProject, false);
  assert.equal(activeChatGroups(base).multiProject, true);
  // 「すべて」でも、出しているプロジェクトが 1 つだけなら見出しの組の下の一覧と同じく 1 つのプロジェクトとして扱う
  assert.equal(activeChatGroups({ ...base, projects: [alpha], grouping: "project" }).grouping, "none");
  assert.deepEqual(sectionIds(r), [["all", [1, 2]]]);
});

test("activeChatGroups: タスク別ならタスクの枠に分け、1 つのプロジェクトに絞ってもそのまま", () => {
  const withTask = [...chats, makeChat(8, { project_id: 1, title: "移行", status: "running", active_at: at(45), task: makeChatTask(63) })];
  const r = activeChatGroups({ ...base, chats: withTask, project: 1, grouping: "task" });
  assert.equal(r.grouping, "task");
  assert.deepEqual(sectionIds(r), [
    ["p1/t:63", [8]],
    ["p1/t:none", [1, 2]],
  ]);
});

test("activeChatGroups: 既読にするボタンは未読のピルだけを選んだときだけ（下書きも選んでいれば出さない）", () => {
  assert.equal(activeChatGroups({ ...base, shownStates: new Set(["unread"] as const) }).unreadOnly, true);
  assert.equal(activeChatGroups({ ...base, shownStates: new Set(["draft", "unread"] as const) }).unreadOnly, false);
  assert.equal(activeChatGroups(base).unreadOnly, false);
});

test("activeChatsEmptyText: 空の理由に近い文（打った言葉 → 状態を絞った → プロジェクトを選んだ → グループで絞った）", () => {
  const empty = { query: "", allStatesShown: true, total: 0, selected: "all" as const, groupFiltered: false };
  assert.equal(activeChatsEmptyText({ ...empty, query: " x " }), "見つかりません");
  assert.equal(activeChatsEmptyText({ ...empty, allStatesShown: false }), "選んだ状態のチャットはありません（上の行で状態を足せます）");
  // 状態を絞っていても、ほかのプロジェクトにはある（total > 0）なら、プロジェクトの文
  assert.equal(activeChatsEmptyText({ ...empty, allStatesShown: false, total: 2, selected: 1 }), "このプロジェクトに作業中・待ちのチャットはありません");
  assert.equal(activeChatsEmptyText({ ...empty, groupFiltered: true }), "グループで絞り込んだプロジェクトに、作業中・待ちのチャットはありません");
  assert.equal(activeChatsEmptyText(empty), "作業中・待ちのチャットはありません");
});
