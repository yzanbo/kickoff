import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { makeProject } from "@shared/projects/testing";
import { approvalIndex } from "@shared/chat/stateCounts";
import { ACTIVE_STATES, activeChatGroups, type ActiveChatsInput, type ActiveDraft } from "./activeChatGroups";

const alpha = makeProject(1, { name: "alpha" });
const beta = makeProject(2, { name: "beta" });
const draft = (key: string, projectId: number, text = ""): ActiveDraft => ({ key, projectId, text, panel: `kanban:${projectId}` });
const chats = [
  makeChat(1, { project_id: 1, title: "作業中のもの", status: "running" }),
  makeChat(2, { project_id: 1, title: "未読のもの", status: "completed", unread: true }),
  makeChat(3, { project_id: 2, title: "回答待ち", status: "running" }),
  makeChat(4, { project_id: 2, title: "既読", status: "completed" }),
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
  grouping: "state",
};
const keys = (r: ReturnType<typeof activeChatGroups>) => r.groups.map((g) => [g.key, g.items.map((i) => i.key)]);

test("activeChatGroups: 下書き → 作業中・回答待ち・未読・失敗の順にまとめ、既読・アーカイブ済みは出さない", () => {
  const r = activeChatGroups(base);
  assert.deepEqual(r.groups.map((g) => g.label), ["下書き", "作業中", "回答待ち", "未読"]);
  assert.deepEqual(r.items.map((i) => i.key), ["draft:kanban:1:new:1", "draft:kanban:2:new:2", "chat:1", "chat:3", "chat:2"]);
  assert.equal(r.total, 5);
  assert.deepEqual(r.stateCounts, { draft: 2, running: 1, needs_input: 1, unread: 1, failed: 0 });
});

test("activeChatGroups: 失敗は未読の後のまとまりに並べ、読んだあとも手当てするまで出す。状態の絞り込みの順は 下書き → 作業中 → 回答待ち → 未読 → 失敗", () => {
  assert.deepEqual([...ACTIVE_STATES], ["draft", "running", "needs_input", "unread", "failed"]);
  const failed = [makeChat(6, { project_id: 1, title: "失敗", status: "failed" }), makeChat(7, { project_id: 1, title: "確認した失敗", status: "failed", failure_handling: "acknowledged" })];
  const r = activeChatGroups({ ...base, chats: [...chats, ...failed] });
  assert.deepEqual(r.groups.map((g) => g.label), ["下書き", "作業中", "回答待ち", "未読", "失敗"]);
  assert.deepEqual(r.groups.at(-1)?.items.map((i) => i.key), ["chat:6"]);
  assert.equal(r.groups.at(-1)?.tone, "failed");
  assert.equal(r.stateCounts.failed, 1);
});

test("activeChatGroups: 文字はチャット・下書きの名前とプロジェクト名で絞る", () => {
  assert.deepEqual(keys(activeChatGroups({ ...base, query: "書きかけ" })), [["draft", ["draft:kanban:1:new:1"]]]);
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
  assert.deepEqual(r.groups.map((g) => g.label), ["未読"]);
  assert.deepEqual(r.items.map((i) => i.key), ["chat:2"]);
  assert.equal(r.total, 1);
  assert.equal(r.stateCounts.draft, 2);
});

test("activeChatGroups: プロジェクトごとなら、下書きはいちばん上のまま、プロジェクトの並びの下を状態ごとに分ける", () => {
  // projects の並び（サイドバーの並び）で、beta を先にする
  const r = activeChatGroups({ ...base, projects: [beta, alpha], grouping: "project" });
  assert.equal(r.byProject, true);
  assert.deepEqual(
    r.groups.map((g) => [g.projectId, g.label]),
    [
      [null, "下書き"],
      [2, "回答待ち"],
      [1, "作業中"],
      [1, "未読"],
    ],
  );
  assert.deepEqual(r.items.map((i) => i.key), ["draft:kanban:1:new:1", "draft:kanban:2:new:2", "chat:3", "chat:1", "chat:2"]);
  // 状態の数・選択肢はまとめ方で変わらない
  assert.deepEqual(r.stateCounts, activeChatGroups({ ...base, projects: [beta, alpha] }).stateCounts);
});

test("activeChatGroups: プロジェクトごとでも、1 つのプロジェクトに絞ったら状態ごとだけ", () => {
  const r = activeChatGroups({ ...base, project: 1, grouping: "project" });
  assert.equal(r.byProject, false);
  assert.deepEqual(r.groups.map((g) => [g.projectId, g.label]), [[null, "下書き"], [null, "作業中"], [null, "未読"]]);
});
