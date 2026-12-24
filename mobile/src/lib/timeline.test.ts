import assert from "node:assert/strict";
import { test } from "vitest";
import { eventSequence, makeEvent } from "@shared/chat/testing";
import { SHOW_VISUAL_RESULT_MARK, UPDATE_VISUAL_RESULT_MARK, visualIdLine } from "@shared/chat/visualEvent";
import { AI_SHOW_VISUAL_TOOL, AI_UPDATE_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { applyEventToLog, lastEventId, mergeAfterEvents, mergeEvents, timelineOf, toolText } from "./timeline";

test("AI 切り替えの前後の返答は、それぞれの AI を表示する", () => {
  const items = timelineOf([
    makeEvent(1, "text", { text: "前" }),
    makeEvent(2, "provider_switched", { from: "claude", to: "codex" }),
    makeEvent(3, "text", { text: "後" }),
  ], "codex");
  assert.deepEqual(items, [
    { kind: "assistant", id: 1, text: "前", math: false, provider: "claude" },
    { kind: "notice", id: 2, text: "Claude Code → Codex に切り替えました" },
    { kind: "assistant", id: 3, text: "後", math: false, provider: "codex" },
  ]);
});

test("timelineOf: 自分の発言・メインの返答・ツールの 1 行（結果で ✓ / ✕）・終わりを並べ、サブエージェントの中身と思考は出さない", () => {
  const events = [
    makeEvent(1, "user", { text: "直して", message_uuid: "m" }),
    makeEvent(2, "thinking", { text: "" }),
    makeEvent(3, "tool_use", { id: "t1", name: "Bash", input: { command: "npm   test" } }),
    makeEvent(4, "tool_use", { id: "t2", name: "Read", input: { file_path: "/a.ts" }, parent: "task" }),
    makeEvent(5, "tool_result", { tool_use_id: "t1", content: "", is_error: true }),
    makeEvent(6, "text", { text: "直しました" }),
    makeEvent(7, "text", { text: "サブの中", parent: "task" }),
    makeEvent(8, "result", { status: "completed" }),
  ];
  assert.deepEqual(timelineOf(events), [
    { kind: "user", id: 1, text: "直して", note: null },
    { kind: "tool", id: 3, name: "コマンド", summary: "npm test", state: "error" },
    { kind: "assistant", id: 6, text: "直しました", math: false },
    { kind: "end", id: 8, status: "終わりました", text: null, completed: true },
  ]);
});

test("timelineOf: AI が描いた図は描いた位置にいちばん新しい中身で、描き直しの位置は 1 行。数式を含む返答には印", () => {
  const items = timelineOf([
    makeEvent(1, "tool_use", { id: "v1", name: "mcp__kickoff_chat__show_visual", input: { lead: "構成の図です。", kind: "svg", code: "<svg>1</svg>", title: "構成" } }),
    makeEvent(2, "tool_result", { tool_use_id: "v1", content: "visual_id: v-abcdefgh", is_error: false }),
    makeEvent(3, "tool_use", { id: "v2", name: "mcp__kickoff_chat__update_visual", input: { visual_id: "v-abcdefgh", code: "<svg>2</svg>" } }),
    makeEvent(4, "tool_result", { tool_use_id: "v2", content: "visual_id: v-abcdefgh", is_error: false }),
    makeEvent(5, "tool_use", { id: "v3", name: "mcp__kickoff_chat__show_visual", input: { kind: "html", code: "<p/>" } }),
    makeEvent(6, "text", { text: "面積は $\\pi r^2$ です" }),
  ]);
  assert.deepEqual(items, [
    { kind: "visual", id: 1, visual: { id: "v-abcdefgh", kind: "svg", code: "<svg>2</svg>", title: "構成", lead: "構成の図です。", shownBy: "v1", updatedBy: ["v2"] }, text: "図を描いています…" },
    { kind: "notice", id: 3, text: "「構成」を描き直しました" },
    { kind: "visual", id: 5, visual: null, text: "図を描いています…" },
    { kind: "assistant", id: 6, text: "面積は $\\pi r^2$ です", math: true },
  ]);
});

test("timelineOf: 質問への回答・拒否の理由・圧縮・失敗の理由", () => {
  const items = timelineOf([
    makeEvent(1, "approval_resolved", { approval_id: "a", kind: "question", action: "answer", answers: { 色は: ["赤", "青"], 形は: "丸" } }),
    makeEvent(4, "approval_resolved", { approval_id: "b", kind: "permission", action: "deny", message: "別の方法で" }),
    makeEvent(5, "approval_resolved", { approval_id: "c", kind: "permission", action: "deny" }),
    makeEvent(2, "compact", { trigger: "auto", pre_tokens: 1 }),
    makeEvent(3, "result", { status: "failed", text: "通信が切れました" }),
  ]);
  assert.deepEqual(items, [
    { kind: "answer", id: 1, label: "質問への回答", text: "色は: 赤、青\n形は: 丸" },
    { kind: "answer", id: 4, label: "拒否の理由", text: "別の方法で" },
    { kind: "notice", id: 2, text: "会話を自動で圧縮しました" },
    { kind: "end", id: 3, status: "失敗しました", text: "通信が切れました", completed: false },
  ]);
});

test("mergeEvents・applyEventToLog: 同じ ID は置き換えて順に並べ、巻き戻しで消えた分を落とす。ほかのチャットの知らせでは変えない", () => {
  const log = mergeEvents([makeEvent(1, "notice", { message: "a" })], [makeEvent(3, "notice", { message: "c" }), makeEvent(2, "notice", { message: "b" })]);
  assert.deepEqual(log.map((e) => e.id), [1, 2, 3]);
  assert.equal(lastEventId(log), 3);
  const other = applyEventToLog(log, 1, { type: "chat_event", project_id: 1, event: makeEvent(4, "notice", { message: "x" }, { chat_id: 2 }) });
  assert.equal(other, log);
  const added = applyEventToLog(log, 1, { type: "chat_event", project_id: 1, event: makeEvent(4, "notice", { message: "d" }) });
  assert.deepEqual(added.map((e) => e.id), [1, 2, 3, 4]);
  const rewound = applyEventToLog(added, 1, { type: "chat_events_deleted", project_id: 1, chat_id: 1, from_event_id: 3 });
  assert.deepEqual(rewound.map((e) => e.id), [1, 2]);
});

test("applyEventToLog: 持っている先頭より古く、持っていない記録の書き換えは足さない（［前を読む］の始まりが飛ばない）。持っていれば差し替える", () => {
  const log = [makeEvent(10, "notice", { message: "a" }), makeEvent(12, "notice", { message: "b" })];
  const send = (id: number) => applyEventToLog(log, 1, { type: "chat_event", project_id: 1, event: makeEvent(id, "notice", { message: "新しい中身" }) });
  assert.equal(send(3), log);
  assert.deepEqual(send(10).map((e) => [e.id, e.type === "notice" && e.data.message]), [[10, "新しい中身"], [12, "b"]]);
  assert.deepEqual(send(11).map((e) => e.id), [10, 11, 12]);
  // まだ何も持っていなければ、届いたものから始める
  assert.deepEqual(applyEventToLog([], 1, { type: "chat_event", project_id: 1, event: log[0] }).map((e) => e.id), [10]);
});

test("toolText: スマホのツールの行もデスクトップと同じ表（ツールの名前と入力の 1 行）", () => {
  assert.equal(toolText.describeToolInput("Edit", { file_path: "/x.ts", old_string: "a" }), "/x.ts");
  assert.equal(toolText.toolLabel("mcp__kickoff_chat__get_user_view"), "画面を見る");
});

test("timelineOf: AI が出したタスクの確かめは、出せたときだけ行の下に押す場所を添える（スマホには押すカードを出さない。なくした種類の前の確かめにも添えない）", () => {
  const propose = (eventId: number, id: string, kind = "relink_chat") => makeEvent(eventId, "tool_use", { id, name: "mcp__kickoff_chat__propose_task", input: { number: 63, kind } });
  const items = timelineOf([
    propose(1, "p1"),
    makeEvent(2, "tool_result", { tool_use_id: "p1", content: "0063 につなぎ替える確かめを出しました（確かめ ID: 7）", is_error: false }),
    propose(3, "p2"),
    makeEvent(4, "tool_result", { tool_use_id: "p2", content: "いまの状態では出せません", is_error: true }),
    // ほかのツールの結果に確かめの印が入っていても添えない
    makeEvent(5, "tool_use", { id: "r1", name: "mcp__kickoff_chat__read_task", input: { number: 63 } }),
    makeEvent(6, "tool_result", { tool_use_id: "r1", content: "（確かめ ID: 7）", is_error: false }),
    // 前に出した「完了にする」の確かめは、パソコンでも押せない「済み」なので添えない
    propose(7, "p4", "done"),
    makeEvent(8, "tool_result", { tool_use_id: "p4", content: "0063 を完了にする確かめを出しました（確かめ ID: 8）", is_error: false }),
    // 結果が届くまでは添えない
    propose(9, "p3"),
  ]);
  assert.deepEqual(
    items.map((item) => (item.kind === "tool" ? [item.name, item.summary, item.note ?? null] : item.kind)),
    [
      ["タスクの確かめを出す", "0063 つなぎ替える", "パソコンのタスクの画面で押せます"],
      ["タスクの確かめを出す", "0063 つなぎ替える", null],
      ["タスクを読む", "0063", null],
      ["タスクの確かめを出す", "0063 完了にする", null],
      ["タスクの確かめを出す", "0063 つなぎ替える", null],
    ],
  );
});

test("timelineOf: コア記録主導の図・未知ラッパー置換・末尾フォールバック（描いた AI は不明）・60件範囲外の更新題名・失敗・サブエージェント非表示", () => {
  const ev = eventSequence();
  const items = timelineOf([
    ev("user", { text: "描いて" }),
    // 1. 未知ラッパーが通常位置でコア記録の図に置換される（元のツール行と二重にならない）
    ev("tool_use", { id: "wrap1", name: "call_mcp_tool", input: { name: "show_visual" } }),
    ev("visual", { action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", lead: "通常位置", title: "初期" }),
    ev("tool_result", { tool_use_id: "wrap1", content: `${SHOW_VISUAL_RESULT_MARK}${visualIdLine("v-11111111")}`, is_error: false }),
    // 2. 直近 60 件範囲外の図に対する描き直し（show が events に無くても確定題名で表示）
    ev("tool_use", { id: "wrap2", name: "call_mcp_tool", input: { name: "update_visual" } }),
    ev("visual", { action: "update", visual_id: "v-old60out", code: "<svg>2</svg>", title: "前の図の確定題名" }),
    ev("tool_result", { tool_use_id: "wrap2", content: `${UPDATE_VISUAL_RESULT_MARK}${visualIdLine("v-old60out")}`, is_error: false }),
    // 3. サブエージェントの図はスマホには出さない
    ev("visual", { action: "show", visual_id: "v-subsub11", kind: "svg", code: "<svg/>", lead: "サブ図", parent: "sub1" }),
    // 4. 未紐づけ図・描き直し・エラー（作業中は出さず、result 直前に描いた AI は不明で出る）
    ev("visual", { action: "show", visual_id: "v-22222222", kind: "mermaid", code: "flowchart TD\nA-->B", lead: "末尾図", title: "末尾" }),
    ev("visual", { action: "update", visual_id: "v-11111111", code: "<svg>3</svg>", title: "上書き後" }),
    ev("visual", { action: "error", tool: "show", error: "lead が空です" }),
    ev("result", { status: "completed" }),
  ]);

  assert.deepEqual(
    items.map((i) => [i.kind, "text" in i ? (i.text ?? "") : "", "failed" in i ? Boolean(i.failed) : false, "unknownOwner" in i ? Boolean(i.unknownOwner) : false]),
    [
      ["user", "描いて", false, false],
      ["visual", "図を描いています…", false, false],
      ["notice", "「前の図の確定題名」を描き直しました", false, false],
      ["visual", "図を描いています…", false, true],
      ["notice", "「上書き後」を描き直しました", false, true],
      ["visual", "図を描けませんでした: lead が空です", true, true],
      ["end", "", false, false],
    ],
  );
  // 元のツールのラッパー行が混ざらず、上書き後の題名・コードも反映され、サブエージェントの図は含まれない
  assert.equal(items[1].kind === "visual" && items[1].visual?.title, "上書き後");
  assert.equal(items[1].kind === "visual" && items[1].visual?.code, "<svg>3</svg>");
  assert.equal(items.some((i) => i.kind === "visual" && i.visual?.id === "v-subsub11"), false);
});

test("mergeAfterEvents: 再接続の ?after= で既存 ID の parent 事後確定を反映し、ページ範囲外の ID は先頭前に差し込まない", () => {
  const base = [
    makeEvent(10, "user", { text: "開始" }),
    makeEvent(11, "visual", { action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", lead: "説明" }),
  ];
  // 変更なしなら参照を保つ
  assert.equal(mergeAfterEvents(base, [base[1]], 11), base);

  // 既存 ID 11 の parent 更新は差し替え、ページ外の id=5 は入れず、id=12 は追加する
  const updated11 = makeEvent(11, "visual", { action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", lead: "説明", parent: "agent-1" });
  const orphan5 = makeEvent(5, "visual", { action: "show", visual_id: "v-00000000", kind: "svg", code: "<svg/>", lead: "範囲外", parent: "agent-0" });
  const next12 = makeEvent(12, "text", { text: "続き" });
  const merged = mergeAfterEvents(base, [orphan5, updated11, next12], 11);
  assert.deepEqual(
    merged.map((e) => e.id),
    [10, 11, 12],
  );
  assert.equal(merged[1].type === "visual" && merged[1].data.parent, "agent-1");
});

test("timelineOf / applyEventToLog: update_visual 失敗の赤色フラグ・未結果中断文言・保存済み中断非二重・parent 後付け更新", () => {
  const ev = eventSequence();
  // 1. CLI 側事前エラー（visual なし）で update_visual が失敗したとき notice に failed: true が付く
  // 2. result までに tool_result が来なかった呼び出しは中断文言になる
  // 3. visual 保存済み＋tool_result 未着で終了した既知呼び出しは Pass 6 で結びつき二重出ししない
  const events = [
    ev("user", { text: "描いて" }),
    ev("tool_use", { id: "upd-err", name: AI_UPDATE_VISUAL_TOOL, input: { visual_id: "v-missing", code: "<svg/>" } }),
    ev("tool_result", { tool_use_id: "upd-err", content: "permission denied", is_error: true }),
    ev("tool_use", { id: "abort-show", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", code: "<svg/>", lead: "中止" } }),
    ev("tool_use", { id: "abort-upd", name: AI_UPDATE_VISUAL_TOOL, input: { visual_id: "v-11111111", code: "<svg/>" } }),
    ev("tool_use", { id: "saved-abort", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", code: "<svg/>", lead: "保存済み" } }),
    ev("visual", { action: "show", visual_id: "v-77777777", kind: "svg", code: "<svg/>", lead: "保存済み", title: "保存図" }),
    ev("result", { status: "cancelled" }),
  ];
  const items = timelineOf(events);
  assert.deepEqual(
    items.map((i) => [i.kind, "text" in i ? i.text : "", "failed" in i ? Boolean(i.failed) : false, i.kind === "visual" ? i.visual?.id ?? null : null]),
    [
      ["user", "描いて", false, null],
      ["notice", "図を描き直せませんでした", true, null],
      ["visual", "図の描画を中断しました", false, null],
      ["notice", "図の描き直しを中断しました", false, null],
      ["visual", "図を描いています…", false, "v-77777777"],
      ["end", null, false, null],
    ],
  );

  // applyEventToLog: parent 後付け chat_event が届いたら同じ ID を差し替える
  const withParent = { ...events[6], data: { ...(events[6].data as Record<string, unknown>), parent: "agent-1" } } as (typeof events)[number];
  const updatedLog = applyEventToLog(events, events[6].chat_id, { type: "chat_event", project_id: 1, event: withParent });
  assert.equal(updatedLog.length, events.length);
  assert.equal(updatedLog[6].type === "visual" && updatedLog[6].data.parent, "agent-1");
});
