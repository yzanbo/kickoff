import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChatEvent, ChatEventType } from "@shared/chat/chatEvent";
import { makeEvent, type EventInput } from "@shared/chat/testing";
import { DEFAULT_FIND_OPTIONS, findPattern } from "@/foundation/ui/lib/textFind";
import { findMatches as findMatchesOf, hiddenUnboundVisualIds } from "./chatFindMatches";

/** 打った文と探し方から探す（画面と同じく findPattern で形を作る） */
const findMatches = (items: ChatEvent[], query: string, caseSensitive = false, opts?: Parameters<typeof findMatchesOf>[2]) =>
  findMatchesOf(items, findPattern(query, { ...DEFAULT_FIND_OPTIONS, caseSensitive }), opts);

const item = <T extends ChatEventType>(id: number, type: T, data: EventInput<T>): ChatEvent => makeEvent(id, type, data);

test("チャットの中の検索: 記録の自分の発言と AI の返答から、流れの順に、発言の中の何番目かを添えて探す", () => {
  const items: ChatEvent[] = [
    item(1, "user", { text: "Kickoff の画面を直して" }),
    item(2, "text", { text: "画面を確認します。画面は…" }),
    item(3, "thinking", { text: "画面" }),
    item(4, "text", { text: "サブの画面", parent: "agent1" }),
    item(6, "text", { text: "KICKOFF" }),
  ];
  assert.deepEqual(findMatches(items, "画面"), [
    { eventId: 1, nth: 0 },
    { eventId: 2, nth: 0 },
    { eventId: 2, nth: 1 },
  ]);
  assert.deepEqual(findMatches(items, "kickoff"), [
    { eventId: 1, nth: 0 },
    { eventId: 6, nth: 0 },
  ]);
  // 大文字・小文字を区別する
  assert.deepEqual(findMatches(items, "KICKOFF", true), [{ eventId: 6, nth: 0 }]);
  assert.deepEqual(findMatches(items, "kickoff", true), []);
  assert.deepEqual(findMatches(items, ""), []);
});

test("チャットの中の検索: 打った空白（半角・全角）も削らずに探す", () => {
  const items: ChatEvent[] = [item(1, "user", { text: "a b　c  d" }), item(2, "text", { text: "Kickoff の画面" })];
  assert.deepEqual(findMatches(items, " "), [
    { eventId: 1, nth: 0 },
    { eventId: 1, nth: 1 },
    { eventId: 1, nth: 2 },
    { eventId: 2, nth: 0 },
  ]);
  assert.deepEqual(findMatches(items, "　"), [{ eventId: 1, nth: 0 }]);
  assert.deepEqual(findMatches(items, "Kickoff "), [{ eventId: 2, nth: 0 }]);
  assert.deepEqual(findMatches(items, " Kickoff"), []);
});

test("チャットの中の検索: 単語単位・正規表現でも探し、正規表現の誤りでは何も探さない", () => {
  const items: ChatEvent[] = [item(1, "user", { text: "cat concat cat" }), item(2, "text", { text: "v1.2 と v10" })];
  assert.deepEqual(findMatchesOf(items, findPattern("cat", { ...DEFAULT_FIND_OPTIONS, wholeWord: true })), [
    { eventId: 1, nth: 0 },
    { eventId: 1, nth: 1 },
  ]);
  assert.deepEqual(findMatchesOf(items, findPattern(String.raw`v\d+`, { ...DEFAULT_FIND_OPTIONS, regex: true })), [
    { eventId: 2, nth: 0 },
    { eventId: 2, nth: 1 },
  ]);
  assert.deepEqual(findMatchesOf(items, findPattern("(", { ...DEFAULT_FIND_OPTIONS, regex: true })), []);
});

test("チャットの中の検索: 新しい図（visual）の前の文と最新題名を nth 連番で探し、サブエージェント・失敗・過去図・古い題名は探さない", () => {
  const items: ChatEvent[] = [
    item(1, "user", { text: "図を見たい" }),
    // 過去チャットの tool_use 図は検索対象外
    item(2, "tool_use", { id: "old", name: "mcp__kickoff_chat__show_visual", input: { kind: "svg", code: "<svg/>", lead: "構成の説明", title: "構成図" } }),
    item(3, "tool_result", { tool_use_id: "old", content: "visual_id: v-aaaaaaaa", is_error: false }),
    // メインの新しい図（show の前の文と、あとから update で変わった最新の題名が同じ eventId: 4 に紐づく）
    item(4, "visual", { action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg>構成コード</svg>", lead: "構成の前の文で、全体の構成です", title: "古い構成図" }),
    item(5, "visual", { action: "update", visual_id: "v-11111111", code: "<svg>改</svg>", title: "新しい構成の構成名", title_changed: true }),
    // 題名の変わらない update・失敗・サブエージェントの図は探さない
    item(6, "visual", { action: "update", visual_id: "v-11111111", code: "<svg>構成再</svg>", title: "新しい構成の構成名" }),
    item(7, "visual", { action: "error", tool: "show", error: "構成エラー", title: "構成失敗" }),
    item(8, "visual", { action: "show", visual_id: "v-22222222", kind: "svg", code: "<svg/>", lead: "サブ構成", title: "サブ構成図", parent: "agent1" }),
  ];
  assert.deepEqual(findMatches(items, "構成"), [
    { eventId: 4, nth: 0, part: "lead" },
    { eventId: 4, nth: 1, part: "lead" },
    { eventId: 4, nth: 0, part: "title" },
    { eventId: 4, nth: 1, part: "title" },
  ]);
  assert.deepEqual(findMatches(items, "古い構成図"), []);
  assert.deepEqual(findMatches(items, "構成コード"), []);
});

test("チャットの中の検索: lead 内の Markdown やパスがあっても題名は part: 'title' 側の先頭（nth: 0）として独立し、作業中の未描画図は除外する", () => {
  // 1. 前の文にファイルパスと Markdown リンクが含まれても、題名の nth は 0 から独立する（earlier + tail 跨ぎ改題も含む）
  const crossTurn: ChatEvent[] = [
    item(10, "visual", {
      action: "show",
      visual_id: "v-11111111",
      kind: "svg",
      code: "",
      lead: "[設計](https://example.com) と `src/app.ts:1` の設計です",
      title: "旧設計",
    }),
    item(11, "result", { status: "completed" }),
    item(12, "visual", {
      action: "update",
      visual_id: "v-11111111",
      code: "<svg/>",
      title: "新設計図",
      title_changed: true,
    }),
    item(13, "result", { status: "completed" }),
  ];
  assert.deepEqual(findMatches(crossTurn, "設計"), [
    { eventId: 10, nth: 0, part: "lead" },
    { eventId: 10, nth: 1, part: "lead" },
    { eventId: 10, nth: 0, part: "title" },
  ]);

  // 2. 作業中ターンでまだ紐づいていない未描画図（id: 22）は除外し、紐づき済みの図（id: 21）は残す
  const running: ChatEvent[] = [
    item(20, "tool_use", { id: "c1", name: "mcp__kickoff_chat__show_visual", input: {} }),
    item(21, "visual", { action: "show", visual_id: "v-22222222", kind: "svg", code: "<svg/>", lead: "描画済み説明", title: "描画済み題" }),
    item(22, "tool_result", { tool_use_id: "c1", content: "visual_id: v-22222222", is_error: false }),
    item(23, "tool_use", { id: "c2", name: "call_mcp_tool", input: {} }),
    item(24, "visual", { action: "show", visual_id: "v-33333333", kind: "svg", code: "<svg/>", lead: "未描画説明", title: "未描画題" }),
  ];
  const hidden = hiddenUnboundVisualIds(running);
  assert.deepEqual([...hidden], [24]);
  assert.deepEqual(findMatches(running, "説明", false, { hiddenVisualIds: hidden }), [{ eventId: 21, nth: 0, part: "lead" }]);

  // ターン終了（result 到達）後は末尾フォールバックで描画されるため除外しない
  const finished: ChatEvent[] = [...running, item(25, "result", { status: "completed" })];
  assert.equal(hiddenUnboundVisualIds(finished).size, 0);
  assert.deepEqual(findMatches(finished, "説明", false, { hiddenVisualIds: hiddenUnboundVisualIds(finished) }), [
    { eventId: 21, nth: 0, part: "lead" },
    { eventId: 24, nth: 0, part: "lead" },
  ]);
});
