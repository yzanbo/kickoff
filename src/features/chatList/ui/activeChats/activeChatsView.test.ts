import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { makeProject } from "@shared/projects/testing";
import { approvalIndex } from "@shared/chat/stateCounts";
import { ACTIVE_CHAT_STATES, activeChatsView, bucketCountsLabel, effectiveGrouping, groupingAfterPress, onlyUnread, stateCountsLabel, type ActiveChatsViewInput } from "./activeChatsView";

const alpha = makeProject(1, { name: "alpha" });
const beta = makeProject(2, { name: "beta" });
// 最近動いた順は 1 → 6（active_at が新しいほど前）
const at = (minute: number) => `2026-01-01T00:${String(minute).padStart(2, "0")}:00Z`;
const chats = [
  makeChat(1, { project_id: 1, title: "作業中", status: "running", active_at: at(50), task: makeChatTask(63) }),
  makeChat(2, { project_id: 2, title: "回答待ち", status: "running", active_at: at(40) }),
  makeChat(3, { project_id: 1, title: "未読", status: "completed", unread: true, active_at: at(30), task: makeChatTask(63) }),
  makeChat(4, { project_id: 1, title: "失敗", status: "failed", active_at: at(20), task: makeChatTask(12) }),
  makeChat(5, { project_id: 2, title: "既読", status: "completed", active_at: at(10) }),
  makeChat(6, { project_id: 1, title: "しまった", status: "running", active_at: at(5), archived_at: at(5) }),
];
const base: ActiveChatsViewInput = { chats, projects: [alpha, beta], states: new Set(ACTIVE_CHAT_STATES), grouping: "none", pending: approvalIndex([{ chat_id: 2 }]) };
const ids = (sections: ReturnType<typeof activeChatsView>["sections"]) => sections.map((s) => [s.key, s.chats.map((c) => c.id)]);

test("activeChatsView: まとめないなら見出しのないまとまり 1 つに、状態が混ざっても最近動いた順。既読とアーカイブ済みは出さず数えない", () => {
  const r = activeChatsView(base);
  assert.deepEqual(ids(r.sections), [["all", [1, 2, 3, 4]]]);
  assert.equal(r.sections[0]?.kind, "all");
  assert.deepEqual(r.counts, { running: 1, needs_input: 1, unread: 1, failed: 1 });
});

test("activeChatsView: 選んだ状態だけを並べ、数は選ばなかった状態も数える", () => {
  const r = activeChatsView({ ...base, states: new Set(["unread", "failed"] as const) });
  assert.deepEqual(ids(r.sections), [["all", [3, 4]]]);
  assert.deepEqual(r.counts, { running: 1, needs_input: 1, unread: 1, failed: 1 });
});

test("activeChatsView: プロジェクト別はプロジェクトの並びの順に、状態の見出しは付けない", () => {
  const r = activeChatsView({ ...base, projects: [beta, alpha], grouping: "project" });
  assert.deepEqual(ids(r.sections), [
    ["p2", [2]],
    ["p1", [1, 3, 4]],
  ]);
  assert.ok(r.sections.every((s) => s.kind === "project" && !s.children));
});

test("activeChatsView: タスク別はプロジェクト → タスクの順 → タスクなし。チャットのないまとまりは出さない", () => {
  const r = activeChatsView({ ...base, grouping: "task" });
  assert.deepEqual(ids(r.sections), [
    ["p1/t:12", [4]],
    ["p1/t:63", [1, 3]],
    ["p2/t:none", [2]],
  ]);
  assert.equal(r.sections[1]?.task?.number, 63);
  assert.equal(r.sections[2]?.label, "タスクなし");
});

test("activeChatsView: 何もなければまとまりも出さない", () => {
  assert.deepEqual(activeChatsView({ ...base, chats: [] }).sections, []);
  assert.deepEqual(activeChatsView({ ...base, chats: [], grouping: "task" }).sections, []);
});

test("activeChatsView: 1 つのプロジェクトだけを出しているなら、プロジェクト別はまとめないで並べ、プロジェクトの名前を出さない（multiProject）", () => {
  const one = activeChatsView({ ...base, chats: chats.filter((c) => c.project_id === 1), projects: [alpha], grouping: "project" });
  assert.equal(one.grouping, "none");
  assert.equal(one.multiProject, false);
  assert.deepEqual(ids(one.sections), [["all", [1, 3, 4]]]);
  const many = activeChatsView({ ...base, grouping: "project" });
  assert.equal(many.grouping, "project");
  assert.equal(many.multiProject, true);
  // タスク別は 1 つのプロジェクトでもそのまま
  assert.equal(activeChatsView({ ...base, projects: [alpha], grouping: "task" }).grouping, "task");
});

test("groupingAfterPress: 実際に並べている形を押しても書き換えない（覚えたプロジェクト別を消さない）。ほかを押せばその値", () => {
  // 1 つのプロジェクトだけ: プロジェクト別を覚えていても「まとめない」で並べているので、「まとめない」を押しても書き換えない
  assert.equal(groupingAfterPress("project", "none", false), null);
  assert.equal(groupingAfterPress("project", "task", false), "task");
  // いくつかのプロジェクト: 並べている形と違えば書き換える
  assert.equal(groupingAfterPress("project", "none", true), "none");
  assert.equal(groupingAfterPress("none", "none", true), null);
  assert.equal(groupingAfterPress("none", "project", true), "project");
});

test("effectiveGrouping: 1 つのプロジェクトだけならプロジェクト別はまとめないで並べ、ほかはそのまま", () => {
  assert.equal(effectiveGrouping("project", true), "none");
  assert.equal(effectiveGrouping("project", false), "project");
  assert.equal(effectiveGrouping("task", true), "task");
  assert.equal(effectiveGrouping("none", false), "none");
});

test("stateCountsLabel: 状態の名前と数を、渡した順に「・」でつなぐ", () => {
  assert.equal(
    stateCountsLabel([
      { label: "作業中", count: 1 },
      { label: "未読", count: 3 },
    ]),
    "作業中 1・未読 3",
  );
  assert.equal(stateCountsLabel([]), "");
});

test("bucketCountsLabel: 0 の状態は出さず、状態の急ぐ順に並べる", () => {
  assert.equal(bucketCountsLabel({ running: 1, needs_input: 0, unread: 3, failed: 0 }), "作業中 1・未読 3");
  assert.equal(bucketCountsLabel({ running: 0, needs_input: 0, unread: 0, failed: 0 }), "");
});

test("onlyUnread: 未読だけを選んでいるときだけ", () => {
  assert.equal(onlyUnread(new Set(["unread"] as const)), true);
  assert.equal(onlyUnread(new Set(["unread", "failed"] as const)), false);
  assert.equal(onlyUnread(new Set(ACTIVE_CHAT_STATES)), false);
});
