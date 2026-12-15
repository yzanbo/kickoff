import { test } from "vitest";
import assert from "node:assert/strict";
import type { ChatEvent } from "@shared/chat/chatEvent";
import { indexOfEvents, type IndexContext } from "@shared/chat/chatIndex";
import { SHOW_VISUAL_RESULT_MARK, UPDATE_VISUAL_RESULT_MARK, visualIdLine } from "@shared/chat/visualEvent";
import { eventSequence } from "@shared/chat/testing";
import { scenarioChat } from "@shared/chat/testing/chatScenarios";
import { AI_SHOW_VISUAL_TOOL, AI_UPDATE_VISUAL_TOOL, collectVisuals } from "./aiVisual";
import { planVisualBindings } from "./visualTimeline";

const NO_CONTEXT: IndexContext = { approvalCallIds: [], backgroundCallIds: [] };

/** 索引 ＋ 末尾（切れ目 s の前は索引、s から後ろは中身のまま） */
const digestAt = (events: readonly ChatEvent[], s: number) =>
  s >= events.length ? indexOfEvents(events, Number.MAX_SAFE_INTEGER, NO_CONTEXT) : [...indexOfEvents(events, events[s].id, NO_CONTEXT), ...events.slice(s)];

test("どの切れ目の索引 ＋ 末尾でも、図の一覧が記録全体から作るものと同じになる（ランダムな記録。種は固定）", () => {
  for (const [seed, running] of [[1, false], [2, true], [3, false], [7, true]] as const) {
    const events = scenarioChat({ turns: 24, seed, running });
    const full = [...collectVisuals(events)];
    assert.ok(full.length > 0, `種 ${seed} の記録に図がある`);
    for (let s = 0; s <= events.length; s++) {
      assert.deepEqual([...collectVisuals(digestAt(events, s))], full, `種 ${seed}・切れ目 ${s}（記録 ${events[s]?.id ?? "終わり"} から末尾）`);
    }
  }
});

const showVisualEvent = (ev: ReturnType<typeof eventSequence>, id: string, title: string) =>
  ev("visual", { action: "show", visual_id: id, kind: "svg", code: `<svg>${id}</svg>`, title, lead: `${title}の前` });

test("新記録と旧記録の混在でも全切れ目の索引＋末尾で図の一覧が一致し、同一ターンでは新記録を正にする", () => {
  const ev = eventSequence();
  const events: ChatEvent[] = [
    // ターン 1: 旧形式の図を描く
    ev("user", { text: "1" }),
    ev("tool_use", { id: "t1", name: AI_SHOW_VISUAL_TOOL, input: { lead: "旧図", kind: "svg", code: "<svg>1</svg>", title: "題1" } }),
    ev("tool_result", { tool_use_id: "t1", content: visualIdLine("v-aaaaaaaa"), is_error: false }),
    ev("result", { status: "completed" }),
    // ターン 2: 新記録で旧図を描き直し、さらに新図を描き、失敗記録も挟む
    ev("user", { text: "2" }),
    ev("tool_use", { id: "t2", name: AI_UPDATE_VISUAL_TOOL, input: { visual_id: "v-aaaaaaaa", code: "<svg>ツール側</svg>" } }),
    ev("visual", { action: "update", visual_id: "v-aaaaaaaa", code: "<svg>新2</svg>", title: "題2", title_changed: true }),
    ev("tool_result", { tool_use_id: "t2", content: visualIdLine("v-aaaaaaaa"), is_error: false }),
    ev("tool_use", { id: "t3", name: AI_SHOW_VISUAL_TOOL, input: { lead: "ツール", kind: "html", code: "<p>old</p>" } }),
    ev("visual", { action: "show", visual_id: "v-bbbbbbbb", kind: "mermaid", code: "flowchart TD\nA-->B", title: "新図", lead: "新図の前" }),
    ev("tool_result", { tool_use_id: "t3", content: visualIdLine("v-bbbbbbbb"), is_error: false }),
    ev("visual", { action: "error", tool: "show", error: "lead が空です" }),
    ev("result", { status: "completed" }),
  ];
  const full = [...collectVisuals(events)];
  assert.equal(full.length, 2);
  assert.deepEqual(full[0][1], {
    id: "v-aaaaaaaa",
    kind: "svg",
    code: "<svg>新2</svg>",
    title: "題2",
    lead: "旧図",
    shownBy: "t1",
    updatedBy: [`visual:${events[6].id}`],
  });
  assert.deepEqual(full[1][1], {
    id: "v-bbbbbbbb",
    kind: "mermaid",
    code: "flowchart TD\nA-->B",
    title: "新図",
    lead: "新図の前",
    shownBy: `visual:${events[9].id}`,
    updatedBy: [],
  });
  for (let s = 0; s <= events.length; s++) {
    assert.deepEqual([...collectVisuals(digestAt(events, s))], full, `切れ目 ${s}`);
  }
});

test("planVisualBindings: 既知ツール名・未知ラッパー・並列・複数描き直しをターン内で 1 対 1 に照合する（非図ツールは誤爆しない）", () => {
  const ev = eventSequence();
  const events: ChatEvent[] = [
    ev("user", { text: "描いて" }),
    // 非図ツール（Bash の出力に同じ visual_id が混ざっても照合対象にしない）
    ev("tool_use", { id: "bash1", name: "Bash", input: { command: "echo" } }),
    ev("tool_result", { tool_use_id: "bash1", content: `${SHOW_VISUAL_RESULT_MARK}${visualIdLine("v-11111111")}`, is_error: false }),
    // 未知ラッパーで show と同じ図への update 2 回
    ev("tool_use", { id: "wrap-show", name: "call_mcp_tool", input: { name: "show_visual" } }),
    showVisualEvent(ev, "v-11111111", "最初の図"),
    ev("tool_result", { tool_use_id: "wrap-show", content: `「最初の図」${SHOW_VISUAL_RESULT_MARK}${visualIdLine("v-11111111")}`, is_error: false }),
    // 並列の既知 show_visual 2 件
    ev("tool_use", { id: "p1", name: AI_SHOW_VISUAL_TOOL, input: {} }),
    ev("tool_use", { id: "p2", name: AI_SHOW_VISUAL_TOOL, input: {} }),
    showVisualEvent(ev, "v-22222222", "並列1"),
    showVisualEvent(ev, "v-33333333", "並列2"),
    ev("tool_result", { tool_use_id: "p1", content: visualIdLine("v-22222222"), is_error: false }),
    ev("tool_result", { tool_use_id: "p2", content: visualIdLine("v-33333333"), is_error: false }),
    // 同じ図への連続 update（未知ラッパー + 既知）
    ev("tool_use", { id: "wrap-upd", name: "call_mcp_tool", input: { name: "update_visual" } }),
    ev("visual", { action: "update", visual_id: "v-11111111", code: "<svg>u1</svg>", title: "最初の図" }),
    ev("tool_result", { tool_use_id: "wrap-upd", content: `${UPDATE_VISUAL_RESULT_MARK}${visualIdLine("v-11111111")}`, is_error: false }),
    ev("tool_use", { id: "known-upd", name: AI_UPDATE_VISUAL_TOOL, input: {} }),
    ev("visual", { action: "update", visual_id: "v-11111111", code: "<svg>u2</svg>", title: "最初の図" }),
    ev("tool_result", { tool_use_id: "known-upd", content: visualIdLine("v-11111111"), is_error: false }),
    ev("result", { status: "completed" }),
  ];

  const plan = planVisualBindings(events);
  assert.equal(plan.byCallId.has("bash1"), false);
  assert.equal(plan.byCallId.get("wrap-show")?.id, events[4].id);
  assert.equal(plan.byCallId.get("p1")?.id, events[8].id);
  assert.equal(plan.byCallId.get("p2")?.id, events[9].id);
  assert.equal(plan.byCallId.get("wrap-upd")?.id, events[13].id);
  assert.equal(plan.byCallId.get("known-upd")?.id, events[16].id);
  assert.equal(plan.fallbackBeforeResult.size, 0);
});

test("planVisualBindings: 失敗（通常・未知ラッパー・CLI 文言改変・CLI 事前拒否）と位置不明の末尾振り分け（作業中は出さず終了後・parent 付きは孤立）", () => {
  const ev = eventSequence();
  const msg = "lead が空です\n図の前の文を書いてください";
  const events: ChatEvent[] = [
    ev("user", { text: "ターン1" }),
    // 1. 既知失敗（同一メッセージ 2 並列 → 挟まれ順で 1 対 1）
    ev("tool_use", { id: "e1", name: AI_SHOW_VISUAL_TOOL, input: {} }),
    ev("visual", { action: "error", tool: "show", error: msg }),
    ev("tool_result", { tool_use_id: "e1", content: msg, is_error: true }),
    ev("tool_use", { id: "e2", name: AI_SHOW_VISUAL_TOOL, input: {} }),
    ev("visual", { action: "error", tool: "show", error: msg }),
    ev("tool_result", { tool_use_id: "e2", content: msg, is_error: true }),
    // 2. 未知ラッパー失敗（JSON エスケープされたエラー文）
    ev("tool_use", { id: "wrap-err", name: "call_mcp_tool", input: {} }),
    ev("visual", { action: "error", tool: "update", error: msg, visual_id: "v-00000000" }),
    ev("tool_result", { tool_use_id: "wrap-err", content: JSON.stringify({ error: msg }), is_error: true }),
    // 3. 既知ツール名で CLI が文言を書き換えた場合（Pass 3）
    ev("tool_use", { id: "rewrite-err", name: AI_UPDATE_VISUAL_TOOL, input: {} }),
    ev("visual", { action: "error", tool: "update", error: "元の理由" }),
    ev("tool_result", { tool_use_id: "rewrite-err", content: "CLI internal failure", is_error: true }),
    // 4. CLI 側事前拒否（visual イベントなし）
    ev("tool_use", { id: "cli-deny", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", code: "<svg/>" } }),
    ev("tool_result", { tool_use_id: "cli-deny", content: "permission denied", is_error: true }),
    // 5. 位置不明のメイン visual と parent 付き未紐づけ visual
    ev("visual", { action: "show", visual_id: "v-44444444", kind: "svg", code: "<svg>u</svg>", lead: "位置不明" }),
    ev("visual", { action: "show", visual_id: "v-55555555", kind: "svg", code: "<svg>sub</svg>", lead: "サブ", parent: "agent-1" }),
    // 6. サブエージェント内の紐付き呼び出し（parent 事後確定に使える ownerParentByVisualId も返す）
    ev("tool_use", { id: "sub-call", name: "call_mcp_tool", input: {}, parent: "agent-2" }),
    ev("visual", { action: "show", visual_id: "v-66666666", kind: "svg", code: "<svg>sub2</svg>", lead: "サブ2" }),
    ev("tool_result", { tool_use_id: "sub-call", content: visualIdLine("v-66666666"), is_error: false, parent: "agent-2" }),
    ev("result", { status: "completed" }),
    // ターン 2（作業中・result なし）: 未紐づけがあっても作業中は末尾へ振り分けない
    ev("user", { text: "作業中" }),
    ev("visual", { action: "show", visual_id: "v-77777777", kind: "svg", code: "<svg>live</svg>", lead: "実行中" }),
  ];

  const plan = planVisualBindings(events);
  const res1 = events[20];
  assert.equal(plan.byCallId.get("e1")?.id, events[2].id);
  assert.equal(plan.byCallId.get("e2")?.id, events[5].id);
  assert.equal(plan.byCallId.get("wrap-err")?.id, events[8].id);
  assert.equal(plan.byCallId.get("rewrite-err")?.id, events[11].id);
  assert.equal(plan.byCallId.has("cli-deny"), false);
  assert.equal(plan.byCallId.get("sub-call")?.id, events[18].id);
  assert.equal(plan.ownerParentByVisualId.get(events[18].id), "agent-2");
  // メインの位置不明分だけが result の直前に振り分けられる（作業中ターンは含まれない）
  assert.deepEqual(
    plan.fallbackBeforeResult.get(res1.id)?.map((v) => v.id),
    [events[15].id],
  );
  assert.equal(plan.fallbackBeforeResult.size, 1);
  assert.deepEqual([...plan.orphanInScope], [events[16].id]);
});

test("planVisualBindings: 並列同一エラー文の input 照合・Pass 5 狭い挟まれ優先・外部 MCP 成功非誤爆・中断時未結果の重複防止", () => {
  const ev = eventSequence();
  const msg = "lead が空です";
  const events: ChatEvent[] = [
    ev("user", { text: "並列テスト" }),
    // 1. 同一エラー文の並列呼び出しでも title が交差する場合に取り違えない
    ev("tool_use", { id: "err-a", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", title: "図A", lead: " " }, parent: "agent-1" }),
    ev("tool_use", { id: "err-b", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", title: "図B", lead: " " } }),
    ev("visual", { action: "error", tool: "show", kind: "svg", title: "図B", error: msg }),
    ev("visual", { action: "error", tool: "show", kind: "svg", title: "図A", error: msg }),
    ev("tool_result", { tool_use_id: "err-a", content: msg, is_error: true, parent: "agent-1" }),
    ev("tool_result", { tool_use_id: "err-b", content: msg, is_error: true }),
    // 2. CLI 事前拒否（title: 拒否図）の中に、別呼び出し（title: 実行図）の改変エラーが挟まれても Pass 5 で誤吸着しない
    ev("tool_use", { id: "deny-outer", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", title: "拒否図", lead: "x" } }),
    ev("tool_use", { id: "exec-inner", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", title: "実行図", lead: "x" } }),
    ev("visual", { action: "error", tool: "show", kind: "svg", title: "実行図", error: "内部失敗" }),
    ev("tool_result", { tool_use_id: "exec-inner", content: "rewritten error", is_error: true }),
    ev("tool_result", { tool_use_id: "deny-outer", content: "permission denied", is_error: true }),
    // 3. 外部 MCP ツールが同じエラー文字列を正常応答（is_error: false）で返しても置換しない
    ev("visual", { action: "error", tool: "show", error: "外部ログと偶然一致" }),
    ev("tool_use", { id: "ext-ok", name: "mcp__external__search", input: {} }),
    ev("tool_result", { tool_use_id: "ext-ok", content: "外部ログと偶然一致", is_error: false }),
    // 4. tool_result 到着前に中断された既知呼び出しはターン終了後に Pass 6 で結びつき末尾へ二重出ししない
    ev("tool_use", { id: "abort-show", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", title: "中断図", lead: "中断前文" } }),
    ev("visual", { action: "show", visual_id: "v-88888888", kind: "svg", code: "<svg/>", title: "中断図", lead: "中断前文" }),
    ev("result", { status: "cancelled" }),
  ];

  const plan = planVisualBindings(events);
  const res = events.at(-1)!;
  assert.equal(plan.byCallId.get("err-a")?.id, events[4].id);
  assert.equal(plan.ownerParentByVisualId.get(events[4].id), "agent-1");
  assert.equal(plan.byCallId.get("err-b")?.id, events[3].id);
  assert.equal(plan.byCallId.has("deny-outer"), false);
  assert.equal(plan.byCallId.get("exec-inner")?.id, events[9].id);
  assert.equal(plan.byCallId.has("ext-ok"), false);
  assert.equal(plan.byCallId.get("abort-show")?.id, events[16].id);
  // 未紐づけの「外部ログと偶然一致」のみ末尾へ出る（中断図 v-88888888 は重複出ししない）
  assert.deepEqual(
    plan.fallbackBeforeResult.get(res.id)?.map((v) => v.id),
    [events[12].id],
  );
});

test("collectVisuals: 新記録と旧記録の題名の前後空白を除去し、空白のみの題名は null に揃える", () => {
  const ev = eventSequence();
  const events: ChatEvent[] = [
    ev("tool_use", { id: "old-1", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", code: "<svg/>", lead: "  旧説明  ", title: "  旧題  " } }),
    ev("tool_result", { tool_use_id: "old-1", content: visualIdLine("v-aaaaaaaa"), is_error: false }),
    ev("tool_use", { id: "old-2", name: AI_UPDATE_VISUAL_TOOL, input: { visual_id: "v-aaaaaaaa", code: "<svg>2</svg>", title: "   " } }),
    ev("tool_result", { tool_use_id: "old-2", content: visualIdLine("v-aaaaaaaa"), is_error: false }),
    ev("result", { status: "completed" }),
    ev("visual", { action: "show", visual_id: "v-bbbbbbbb", kind: "svg", code: "<svg/>", lead: "新説明", title: "   " }),
    ev("visual", { action: "update", visual_id: "v-bbbbbbbb", code: "<svg>2</svg>", title: "  新題改  " }),
    ev("result", { status: "completed" }),
  ];
  const visuals = collectVisuals(events);
  assert.equal(visuals.get("v-aaaaaaaa")?.title, "旧題");
  assert.equal(visuals.get("v-bbbbbbbb")?.title, "新題改");
});
