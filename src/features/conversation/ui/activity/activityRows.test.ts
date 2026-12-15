import assert from "node:assert/strict";
import { beforeEach, test } from "vitest";
import { swapContributions } from "@/foundation/ui/points";
import type { SubagentEntry } from "@shared/chat/subagents";
import { relayMessage } from "@shared/chat/prompts";
import { eventSequence, makeSubagent } from "@shared/chat/testing";
import { SHOW_VISUAL_RESULT_MARK, visualIdLine } from "@shared/chat/visualEvent";
import { collectSubagents } from "@shared/chat/subagents";
import type { ChatEvent } from "@shared/chat/chatEvent";
import { activityRows, agentScope, agentTargetOf, filterActivity, focusedRowIndexes, type ActivityRow } from "./activityRows";
import { subagentTree } from "@/features/subagents/ui";

/** 2026-11-01 00:00:00 から sec 秒後の時刻 */
const at = (sec: number) => new Date(Date.UTC(2026, 10, 1, 0, 0, sec)).toISOString();
const summary = (rows: ReturnType<typeof activityRows>) => rows.map((r) => [r.agent ?? "main", r.kind, r.text]);

// ツールの文（toolText）は Kickoff のツールの表がなくても作れる（ここでは Claude Code のツールだけ）
beforeEach(() => swapContributions([]));

test("activityRows: メインの指示・ツール・返答・作業の終わりを時刻の順に、1 行目だけ・続けてのツールは 1 行で", () => {
  const ev = eventSequence();
  const events = [
    ev("user", { text: "型エラーを直して\n詳しくは…" }, { created_at: at(0) }),
    ev("tool_use", { id: "b1", name: "Bash", input: { command: "npm run typecheck" } }, { created_at: at(1) }),
    ev("tool_result", { tool_use_id: "b1", content: "ok", is_error: false }, { created_at: at(5) }),
    ev("text", { text: "読みます" }, { created_at: at(5) }),
    ev("tool_use", { id: "r1", name: "Read", input: { file_path: "/r/a.ts" } }, { created_at: at(6) }),
    ev("tool_use", { id: "r2", name: "Read", input: { file_path: "/r/b.ts" } }, { created_at: at(6) }),
    ev("tool_result", { tool_use_id: "r1", content: "", is_error: false }, { created_at: at(7) }),
    ev("tool_result", { tool_use_id: "r2", content: "", is_error: false }, { created_at: at(8) }),
    ev("text", { text: "原因は exec の型です。\n…" }, { created_at: at(9) }),
    ev("result", { status: "completed", text: "原因は…" }, { created_at: at(10) }),
  ];
  const rows = activityRows(events, subagentTree([]), false);
  assert.deepEqual(summary(rows), [
    ["main", "prompt", "指示「型エラーを直して」"],
    ["main", "tools", "コマンド: npm run typecheck"],
    ["main", "reply", "返答「読みます」"],
    ["main", "tools", "2個のファイルを読み取り"],
    ["main", "reply", "返答「原因は exec の型です。」"],
    ["main", "turn", "作業の終わり"],
  ]);
  assert.equal(rows[1].durationMs, 4000);
  assert.equal(rows[3].durationMs, 2000);
  assert.equal(rows[5].durationMs, 10_000);
});

test("activityRows: サブエージェントの動きは起動の行のあとに時刻の順で混ざり、終わりの行で報告先とかかった時間", () => {
  const ev = eventSequence();
  const events = [
    ev("user", { text: "調べて" }, { created_at: at(0) }),
    ev("tool_use", { id: "a1", name: "Agent", input: { description: "調査", prompt: "…" } }, { created_at: at(1) }),
    ev("tool_use", { id: "ag", name: "Grep", input: { pattern: "x" }, parent: "a1" }, { created_at: at(3) }),
    ev("tool_result", { tool_use_id: "ag", content: "1", is_error: false, parent: "a1" }, { created_at: at(4) }),
    ev("tool_use", { id: "b1", name: "Agent", input: { description: "洗い出し", prompt: "…" }, parent: "a1" }, { created_at: at(5) }),
    ev("tool_use", { id: "m1", name: "Glob", input: { pattern: "*.ts" } }, { created_at: at(6) }),
    ev("tool_result", { tool_use_id: "m1", content: "", is_error: false }, { created_at: at(6) }),
  ];
  const tree = subagentTree([
    makeSubagent("a1", { description: "調査", status: "completed", startedAt: at(1), endedAt: at(20) }),
    makeSubagent("b1", { description: "洗い出し", parentKey: "a1", status: "completed", startedAt: at(5), endedAt: at(15) }),
  ]);
  const rows = activityRows(events, tree, false);
  assert.deepEqual(summary(rows), [
    ["main", "prompt", "指示「調べて」"],
    ["main", "launch", "サブエージェント「調査」を起動"],
    ["a1", "tools", "検索: x"],
    ["a1", "launch", "サブエージェント「洗い出し」を起動"],
    ["main", "tools", "ファイル検索: *.ts"],
    ["b1", "end", "報告 → 調査"],
    ["a1", "end", "報告 → メインエージェント"],
  ]);
  assert.equal(rows.find((r) => r.kind === "launch")?.child, "a1");
  assert.equal(rows.find((r) => r.key === "end-a1")?.durationMs, 19_000);
});

test("activityRows: 終わりの行の文はカード・一覧と同じ状態の文（受け取り待ち・届いていない・通信で中断・中断を見分ける）", () => {
  const ended = (key: string, extra: Partial<SubagentEntry>) => makeSubagent(key, { startedAt: at(1), endedAt: at(9), ...extra });
  const tree = subagentTree([
    ended("p", { status: "completed", delivery: "pending" }),
    ended("l", { status: "completed", delivery: "lost" }),
    ended("n", { status: "stopped", network: true }),
    ended("s", { status: "stopped" }),
    ended("f", { status: "failed", outputLimit: true }),
  ]);
  const ends = activityRows([], tree, false).filter((r) => r.kind === "end");
  assert.deepEqual(
    ends.map((r) => [r.agent, r.text, r.failed]),
    [
      ["p", "報告 → メインエージェント（受け取り待ち）", false],
      ["l", "報告が届いていません", true],
      ["n", "通信の切断で中断", true],
      ["s", "中断", false],
      ["f", "失敗（出力の上限）", true],
    ],
  );
});

test("activityRows: 結果の届いていないツールは、持ち主が動いているときだけ実行中（前の作業で止まったものは実行中にしない）", () => {
  const ev = eventSequence();
  const events = [
    ev("tool_use", { id: "old", name: "Bash", input: { command: "sleep 9" } }, { created_at: at(0) }),
    ev("result", { status: "cancelled" }, { created_at: at(1) }),
    ev("user", { text: "続けて" }, { created_at: at(2) }),
    ev("tool_use", { id: "now", name: "Bash", input: { command: "npm test" } }, { created_at: at(3) }),
  ];
  const rows = activityRows(events, subagentTree([]), true);
  const tools = rows.filter((r) => r.kind === "tools");
  assert.deepEqual(tools.map((r) => [r.text, Boolean(r.running)]), [
    ["コマンド: sleep 9", false],
    ["コマンド: npm test", true],
  ]);
  assert.equal(activityRows(events, subagentTree([]), false).some((r) => r.running), false);
});

test("activityRows: チャット欄から伝えた指示は宛先付き、中の手順が届かない実行中のものは途中経過の最後のツールを 1 行", () => {
  const ev = eventSequence();
  const events = [
    ev("tool_use", { id: "a1", name: "Agent", input: { description: "調査" } }, { created_at: at(0) }),
    ev("tool_use", { id: "c1", name: "Agent", input: { description: "内側" }, parent: "a1" }, { created_at: at(1) }),
    ev("user", { text: relayMessage("ag-1", "調査", "テストも見て") }, { created_at: at(2) }),
  ];
  const tree = subagentTree([
    makeSubagent("a1", { description: "調査", agentId: "ag-1", startedAt: at(0) }),
    makeSubagent("c1", { description: "内側", parentKey: "a1", startedAt: at(1), lastTool: "Glob", lastActivityAt: at(3) }),
  ]);
  const rows = activityRows(events, tree, true);
  assert.deepEqual(summary(rows), [
    ["main", "launch", "サブエージェント「調査」を起動"],
    ["a1", "launch", "サブエージェント「内側」を起動"],
    ["main", "prompt", "伝える → 調査「テストも見て」"],
    ["c1", "now", "いま: Glob"],
  ]);
});

test("filterActivity: メインだけ・そのサブエージェントと配下だけ（その起動の行は外す）", () => {
  const ev = eventSequence();
  const events = [
    ev("tool_use", { id: "a1", name: "Agent", input: { description: "調査" } }, { created_at: at(0) }),
    ev("text", { text: "読みます", parent: "a1" }, { created_at: at(1) }),
    ev("tool_use", { id: "b1", name: "Agent", input: { description: "内側" }, parent: "a1" }, { created_at: at(2) }),
    ev("text", { text: "探します", parent: "b1" }, { created_at: at(3) }),
    ev("text", { text: "待っています" }, { created_at: at(4) }),
  ];
  const tree = subagentTree([makeSubagent("a1"), makeSubagent("b1", { parentKey: "a1" })]);
  const rows = activityRows(events, tree, true);
  assert.deepEqual(filterActivity(rows, tree, { kind: "main" }).map((r) => r.text), ["サブエージェント「a1」を起動", "返答「待っています」"]);
  assert.deepEqual(filterActivity(rows, tree, { kind: "agent", key: "a1" }).map((r) => r.text), [
    "発言「読みます」",
    "サブエージェント「b1」を起動",
    "発言「探します」",
  ]);
  assert.equal(filterActivity(rows, tree, { kind: "all" }), rows);
});

test("focusedRowIndexes: そのサブエージェントの起動の行・中の行・配下の行の位置（メインとほかのサブエージェントは外す）", () => {
  const ev = eventSequence();
  const events = [
    ev("tool_use", { id: "a1", name: "Agent", input: { description: "調査" } }, { created_at: at(0) }),
    ev("tool_use", { id: "c1", name: "Agent", input: { description: "別" } }, { created_at: at(0) }),
    ev("text", { text: "読みます", parent: "a1" }, { created_at: at(1) }),
    ev("text", { text: "書きます", parent: "c1" }, { created_at: at(1) }),
    ev("tool_use", { id: "b1", name: "Agent", input: { description: "内側" }, parent: "a1" }, { created_at: at(2) }),
    ev("text", { text: "探します", parent: "b1" }, { created_at: at(3) }),
    ev("text", { text: "待っています" }, { created_at: at(4) }),
  ];
  const tree = subagentTree([makeSubagent("a1"), makeSubagent("c1"), makeSubagent("b1", { parentKey: "a1" })]);
  const rows = activityRows(events, tree, true);
  const texts = (scope: Set<string>) => focusedRowIndexes(rows, scope).map((i) => rows[i].text);
  assert.deepEqual([...agentScope(tree, "a1")].sort(), ["a1", "b1"]);
  assert.deepEqual(texts(agentScope(tree, "a1")), ["サブエージェント「a1」を起動", "発言「読みます」", "サブエージェント「b1」を起動", "発言「探します」"]);
  assert.deepEqual(texts(agentScope(tree, "b1")), ["サブエージェント「b1」を起動", "発言「探します」"]);
});

test("agentTargetOf: 起動の行は起動した子・終わりといまの行はそのサブエージェント・中の行はその記録、メインの行はなし", () => {
  const row = (extra: Partial<ActivityRow>): ActivityRow => ({ key: "k", kind: "tools", agent: null, at: at(0), text: "", ...extra });
  assert.deepEqual(agentTargetOf(row({ kind: "launch", agent: null, child: "a1", eventId: 3 })), { key: "a1" });
  assert.deepEqual(agentTargetOf(row({ kind: "end", agent: "a1", eventId: 9 })), { key: "a1" });
  assert.deepEqual(agentTargetOf(row({ kind: "now", agent: "a1" })), { key: "a1" });
  assert.deepEqual(agentTargetOf(row({ kind: "tools", agent: "a1", eventId: 5 })), { key: "a1", eventId: 5 });
  // まとめたツールのうちの 1 回
  assert.deepEqual(agentTargetOf(row({ kind: "tools", agent: "a1", eventId: 5 }), 6), { key: "a1", eventId: 6 });
  assert.equal(agentTargetOf(row({ kind: "tools", agent: null, eventId: 5 })), null);
});

/** サブエージェント 25 件がそれぞれ 9 回 Bash を流した、500 件ほどの記録 */
function bigLog(): ChatEvent[] {
  const ev = eventSequence();
  const events: ChatEvent[] = [ev("user", { text: "調べて" })];
  for (let a = 0; a < 25; a++) {
    const key = `agent${a}`;
    events.push(ev("tool_use", { id: key, name: "Agent", input: { description: `調査${a}`, subagent_type: "general-purpose", prompt: "p" } }));
    for (let i = 0; i < 9; i++) {
      events.push(ev("tool_use", { id: `${key}-b${i}`, name: "Bash", input: { command: `ls ${i}` }, parent: key }));
      events.push(ev("tool_result", { tool_use_id: `${key}-b${i}`, content: "ok", is_error: false, parent: key }));
    }
    events.push(ev("tool_result", { tool_use_id: key, content: "報告", is_error: false }));
  }
  events.push(ev("result", { status: "completed", text: "済み" }));
  return events;
}

// 10-9.12: サブエージェントごとに記録の全体をたどらず、索引（subagentEvents）で流れごとの記録だけを渡す。
// この記録で 1 回あたり 0.8〜1.0 ms → 0.5 ms（2026-11-24・M2 Pro。行は同じ 77 行）
test("activityRows: 500 件ほどの記録（サブエージェント 25 件）でも、サブエージェントごとに手順と報告の行を作る（索引で流れごとに読む。0.8〜1.0 ms → 0.5 ms）", () => {
  const events = bigLog();
  const tree = subagentTree(collectSubagents(events, {}, false));
  const rows = activityRows(events, tree, false);
  assert.equal(rows.length, 77);
  for (let a = 0; a < 25; a++) assert.deepEqual(rows.filter((r) => r.agent === `agent${a}`).map((r) => r.kind), ["tools", "end"]);
});

test("activityRows: コア記録の図（未知ラッパー置換・末尾フォールバック・描き直し・失敗・サブエージェント）を行にでき、call なしでも落ちない", () => {
  const ev = eventSequence();
  const events = [
    ev("user", { text: "描いて" }, { created_at: at(0) }),
    ev("tool_use", { id: "wrap", name: "call_mcp_tool", input: {} }, { created_at: at(1) }),
    ev("visual", { action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", lead: "A", title: "構成図" }, { created_at: at(2) }),
    ev("tool_result", { tool_use_id: "wrap", content: `${SHOW_VISUAL_RESULT_MARK}${visualIdLine("v-11111111")}`, is_error: false }, { created_at: at(3) }),
    ev("visual", { action: "update", visual_id: "v-11111111", code: "<svg>2</svg>", title: "構成図改" }, { created_at: at(4) }),
    ev("visual", { action: "error", tool: "show", error: "空です", title: "誤" }, { created_at: at(5) }),
    ev("tool_use", { id: "a1", name: "Agent", input: { description: "子" } }, { created_at: at(6) }),
    ev("visual", { action: "show", visual_id: "v-22222222", kind: "mermaid", code: "flowchart LR\nA-->B", lead: "B", parent: "a1" }, { created_at: at(7) }),
    ev("result", { status: "completed" }, { created_at: at(8) }),
  ];
  const tree = subagentTree([makeSubagent("a1", { description: "子", status: "completed", startedAt: at(6), endedAt: at(8) })]);
  const rows = activityRows(events, tree, false);
  const visRows = rows.filter((r) => r.text.startsWith("図"));
  assert.deepEqual(
    visRows.map((r) => [r.agent ?? "main", r.text, r.failed ?? false]),
    [
      ["main", "図を描く: 構成図（SVG）", false],
      ["main", "図を描き直す: 構成図改", false],
      ["main", "図の描画に失敗: 誤", true],
      ["a1", "図を描く: （Mermaid）", false],
    ],
  );
});
