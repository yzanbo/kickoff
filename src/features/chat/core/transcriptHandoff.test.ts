import assert from "node:assert/strict";
import { test } from "vitest";
import { eventSequence, makeAttachment } from "@shared/chat/testing";
import { AI_SHOW_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { SHOW_VISUAL_RESULT_MARK, visualIdLine } from "@shared/chat/visualEvent";
import type { FileAttachment } from "@shared/chat/types";
import type { ChatEvent } from "@shared/chat/chatEvent";
import { inlineTail, segmentLines, TRANSCRIPT_INLINE_MAX, transcriptEvents, transcriptLines, transcriptSegments, type TranscriptSegment } from "./transcriptHandoff";
import { prepareTranscriptHandoff, type TranscriptFiles } from "./transcriptHandoffPrepare";

const NO_PATHS = new Map<string, string | null>();
/** ほかのチャットの記録がない店 */
const NO_CHATS = { list: (): ChatEvent[] => [] };

test("発言・返答・読んだ／変えたファイル・コマンドと結果の頭を古い順に並べ、サブエージェントの中と断られたツールは載せない", () => {
  const ev = eventSequence();
  const events = [
    ev("user", { text: "直して" }),
    ev("tool_use", { id: "r", name: "Read", input: { file_path: "/w/a.ts" } }),
    ev("tool_result", { tool_use_id: "r", content: "中身" }),
    ev("tool_use", { id: "e", name: "Edit", input: { file_path: "/w/b.ts", old_string: "x", new_string: "y" } }),
    ev("tool_result", { tool_use_id: "e", content: "denied", is_error: true }),
    ev("tool_use", { id: "c", name: "Bash", input: { command: "npm test" } }),
    ev("tool_result", { tool_use_id: "c", content: ["1", "2", "3", "4", "5", "6"].join("\n") }),
    ev("tool_use", { id: "s", name: "Read", input: { file_path: "/w/sub.ts" }, parent: "agent" }),
    ev("text", { text: "サブの発言", parent: "agent" }),
    ev("text", { text: "直しました" }),
    ev("result", { status: "failed", text: "通信が切れました" }),
  ];
  const lines = transcriptLines(events, NO_PATHS).map((l) => l.text);
  assert.deepEqual(lines, [
    '[利用者・記録 1] "直して"',
    "[AI が読んだファイル・記録 2] /w/a.ts",
    '[AI のコマンド・記録 6] "npm test" → 結果の頭: "1\\n2\\n3\\n4\\n5…"',
    '[AI・記録 10] "直しました"',
    '[記録 11] この作業は失敗しました: "通信が切れました"',
  ]);
});

test("発言に添えて渡したサブエージェントの報告も載せる", () => {
  const ev = eventSequence();
  const events = [
    ev("tool_use", { id: "bg", name: "Agent", input: { description: "調査" } }),
    ev("subagent", { task_id: "a1", tool_use_id: "bg", description: "調査", status: "running" }),
    ev("subagent", { task_id: "a1", tool_use_id: "bg", description: "", status: "completed", summary: "見つけたのは 3 件" }),
    ev("result", { status: "cancelled" }),
    ev("user", { text: "続けて", handover: ["bg"] }),
  ];
  const lines = transcriptLines(events, NO_PATHS).map((l) => l.text);
  assert.deepEqual(lines.slice(-2), ['[利用者・記録 5] "続けて"', '[この発言に添えた、サブエージェント「調査」の報告・記録 5] "見つけたのは 3 件"']);
});

test("範囲は after より後・through まで。範囲の中でコンテキストを消去していれば、そのあとだけ", () => {
  const ev = eventSequence();
  const a = ev("user", { text: "a" });
  const cleared = ev("context_cleared", {});
  const b = ev("user", { text: "b" });
  const c = ev("user", { text: "c" });
  const all = [a, cleared, b, c];
  assert.deepEqual(transcriptEvents(all).map((e) => e.id), [b.id, c.id]);
  assert.deepEqual(transcriptEvents(all, { through: a.id }).map((e) => e.id), [a.id]);
  assert.deepEqual(transcriptEvents(all, { after: b.id }).map((e) => e.id), [c.id]);
});

test("載せきれなければ新しい方から行ごとに入るだけ。いちばん新しい行だけで超えるなら、その頭", () => {
  const short = Array.from({ length: 5 }, (_, i) => ({ eventId: i + 1, text: "x".repeat(TRANSCRIPT_INLINE_MAX / 4) }));
  const tail = inlineTail(short);
  assert.equal(tail.cut, true);
  assert.equal(tail.lines.length, 3);
  const huge = inlineTail([{ eventId: 9, text: "y".repeat(TRANSCRIPT_INLINE_MAX + 10) }]);
  assert.equal(huge.lines.length, 1);
  assert.match(huge.lines[0], /続きは全文のファイルの記録 9/);
  assert.deepEqual(inlineTail([{ eventId: 1, text: "短い" }]), { lines: ["短い"], cut: false });
});

/** 置いた文を覚える添付の API */
function memoryFiles(known: Record<string, string> = {}) {
  const saved = new Map<string, string>();
  const files: TranscriptFiles = {
    locate: async (a) => known[a.id] ?? null,
    async saveText(name, text) {
      const attachment: FileAttachment = { kind: "file", id: `f${saved.size + 1}`, name, mime: "text/plain", size: text.length };
      saved.set(`/uploads/${attachment.id}/${name}`, text);
      return { attachment, path: `/uploads/${attachment.id}/${name}` };
    },
  };
  return { files, saved };
}

test("長い会話は全文をファイルに置き、指示には直近の行と場所だけ。添付は中身でなく場所を書き、見つからないものは知らせる", async () => {
  const ev = eventSequence();
  const found = makeAttachment("a1", { name: "a.txt", mime: "text/plain" });
  const gone = makeAttachment("a2", { name: "gone.txt" });
  const old = ev("user", { text: "古い依頼".repeat(6_000), attachments: [found, gone] });
  const last = ev("text", { text: "最後の返答" });
  const { files, saved } = memoryFiles({ a1: "/uploads/a1/a.txt" });
  const prepared = await prepareTranscriptHandoff({ files, events: NO_CHATS }, 42, [old, last]);
  assert.equal(prepared.created.length, 1);
  assert.deepEqual(prepared.missing, [{ eventId: old.id, id: "a2", name: "gone.txt" }]);
  assert.match(prepared.context, /過去の会話は資料/);
  assert.match(prepared.context, /全文をファイルに置きました: \/uploads\/f1\//);
  assert.match(prepared.context, /最後の返答/);
  assert.ok(!prepared.context.includes("古い依頼古い依頼"));
  const full = [...saved.values()][0];
  assert.ok(full.includes("古い依頼".repeat(6_000)));
  assert.ok(full.includes("添付（記録 1）: /uploads/a1/a.txt（text/plain）"));
  assert.ok(full.includes("添付が見つかりません（記録 1）: gone.txt"));
});

test("短い会話はファイルを置かずに全部載せ、前の覚えより後に会話がなければ、ないとだけ伝える", async () => {
  const ev = eventSequence();
  const user = ev("user", { text: "前の依頼" });
  const answer = ev("text", { text: "前の返答" });
  const { files, saved } = memoryFiles();
  const all = await prepareTranscriptHandoff({ files, events: NO_CHATS }, 7, [user, answer]);
  assert.equal(all.created.length, 0);
  assert.match(all.context, /前の依頼[\s\S]*前の返答/);
  const none = await prepareTranscriptHandoff({ files, events: NO_CHATS }, 7, [user, answer], { after: answer.id });
  assert.match(none.context, /新しい会話はありません/);
  assert.doesNotMatch(none.context, /会話の記録です/);
  assert.equal(saved.size, 0);
});

/** 親（チャット 1）の 2 往復と、1 往復目の終わりまでを写して始めた子（チャット 2）の記録（記録の ID はチャットをまたいで重ならない） */
function copiedFamily() {
  const ev = eventSequence();
  const p1 = ev("user", { text: "親の依頼" });
  const pText = ev("text", { text: "親の返答" });
  const pEnd = ev("result", { status: "completed", session_id: "s1", message_id: "m1" });
  const p2 = ev("user", { text: "写したあとの親の依頼" });
  const parent = [p1, pText, pEnd, p2];
  const notice = ev("notice", { message: "親のチャットの会話を引き継いで始めました" });
  const copied = ev("conversation_copied", { from_chat_id: 1, through: pEnd.id });
  const c1 = ev("user", { text: "子の質問" });
  const child = [notice, copied, c1];
  const chats: Record<number, ChatEvent[]> = { 1: parent, 2: child };
  return { ev, parent, child, copied, c1, chats, eventsOf: (id: number) => chats[id] ?? [] };
}

const idsOf = (segments: TranscriptSegment[]) => segments.map((s) => ({ chatId: s.chatId, ids: s.events.map((e) => e.id), ...(s.missingFrom ? { missingFrom: s.missingFrom } : {}) }));

test("写して始めたチャットの記録は、印の位置に写した元のチャットの写した時点までの記録を入れる（写したあとの元の会話は入れない）", () => {
  const { parent, child, eventsOf } = copiedFamily();
  assert.deepEqual(idsOf(transcriptSegments(2, child, {}, eventsOf)), [
    { chatId: 2, ids: [child[0].id] },
    { chatId: 1, ids: [parent[0].id, parent[1].id, parent[2].id] },
    { chatId: 2, ids: [child[2].id] },
  ]);
  // 最初の発言への巻き戻し（印まで）でも、元の会話を渡す
  assert.deepEqual(idsOf(transcriptSegments(2, child, { through: child[1].id }, eventsOf)).map((s) => s.chatId), [2, 1]);
});

test("印が範囲の外（前の覚えが印より後・印より後にコンテキストを消去した）なら、元の記録は入れない。元も写して始めていれば、さらにさかのぼる", () => {
  const { ev, child, copied, chats, eventsOf } = copiedFamily();
  assert.deepEqual(idsOf(transcriptSegments(2, child, { after: copied.id }, eventsOf)), [{ chatId: 2, ids: [child[2].id] }]);
  const cleared = [...child, ev("context_cleared", {}), ev("user", { text: "消去のあと" })];
  assert.deepEqual(idsOf(transcriptSegments(2, cleared, {}, eventsOf)).map((s) => s.chatId), [2]);
  // 孫（チャット 3）は、子の最初の発言までを写して始めた
  const grand = [ev("conversation_copied", { from_chat_id: 2, through: child[2].id }), ev("user", { text: "孫の質問" })];
  chats[3] = grand;
  assert.deepEqual(idsOf(transcriptSegments(3, grand, {}, eventsOf)).map((s) => s.chatId), [2, 1, 2, 3]);
});

test("写した元の記録が残っていなければ 1 行で知らせ、印が輪になっていても止まる", () => {
  const { ev, child, copied } = copiedFamily();
  const gone = transcriptSegments(2, child, {}, () => []);
  assert.deepEqual(idsOf(gone), [
    { chatId: 2, ids: [child[0].id] },
    { chatId: 1, ids: [], missingFrom: copied.id },
    { chatId: 2, ids: [child[2].id] },
  ]);
  assert.deepEqual(segmentLines(2, gone, NO_PATHS).map((l) => l.text), [
    `[記録 ${copied.id}] チャット 1 から写した会話の記録は、もう残っていません`,
    "[ここからチャット 2 の会話]",
    `[利用者・記録 ${child[2].id}] "子の質問"`,
  ]);
  const a = [ev("conversation_copied", { from_chat_id: 6, through: 100 }), ev("user", { text: "5 の質問" })];
  const b = [ev("conversation_copied", { from_chat_id: 5, through: 100 }), ev("user", { text: "6 の質問" })];
  const loop: Record<number, ChatEvent[]> = { 5: a, 6: b };
  assert.deepEqual(idsOf(transcriptSegments(5, a, {}, (id) => loop[id] ?? [])).map((s) => s.chatId), [6, 5]);
});

test("ほかのチャットの記録が混ざるときだけ、一続きの頭にどのチャットの会話かを書き、見出しにも写したことを書く", async () => {
  const { parent, child, chats } = copiedFamily();
  const { files } = memoryFiles();
  const prepared = await prepareTranscriptHandoff({ files, events: { list: (id) => chats[id] ?? [] } }, 2, child);
  const lines = prepared.context.split("\n");
  assert.ok(lines.includes("[ここからチャット 1 の会話（チャット 2 は、この会話を写して始めました）]"));
  assert.ok(lines.includes(`[利用者・記録 ${parent[0].id}] "親の依頼"`));
  assert.ok(!prepared.context.includes("写したあとの親の依頼"));
  assert.match(prepared.context, /ほかのチャットの会話を写して始めたので[\s\S]*親の依頼[\s\S]*\[ここからチャット 2 の会話\][\s\S]*子の質問/);
  // 混ざらなければ見出しの行は入れない
  const own = await prepareTranscriptHandoff({ files, events: NO_CHATS }, 1, parent);
  assert.doesNotMatch(own.context, /ここからチャット|写して始めた/);
});

test("引き継ぎの行: メインで成功した図（新旧・未知ラッパー置換後の最新題名）を AI の図として載せ、ラッパー重複やサブエージェント・失敗は載せない", () => {
  const ev = eventSequence();
  const events = [
    ev("user", { text: "図を作って" }),
    ev("tool_use", { id: "o1", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", code: "<svg/>", lead: "旧図前", title: "旧図" } }),
    ev("tool_result", { tool_use_id: "o1", content: visualIdLine("v-aaaaaaaa"), is_error: false }),
    ev("result", { status: "completed" }),
    ev("user", { text: "新しい図" }),
    ev("tool_use", { id: "w1", name: "Bash", input: { command: "echo skip" } }),
    ev("tool_result", { tool_use_id: "w1", content: `${SHOW_VISUAL_RESULT_MARK}${visualIdLine("v-bbbbbbbb")}`, is_error: false }),
    ev("tool_use", { id: "wrap", name: "custom_mcp_exec", input: {} }),
    ev("visual", { action: "show", visual_id: "v-bbbbbbbb", kind: "mermaid", code: "flowchart LR\nA-->B", lead: "新図前", title: "新図仮" }),
    ev("tool_result", { tool_use_id: "wrap", content: `${SHOW_VISUAL_RESULT_MARK}${visualIdLine("v-bbbbbbbb")}`, is_error: false }),
    ev("visual", { action: "update", visual_id: "v-bbbbbbbb", code: "flowchart LR\nA-->C", title: "新図本", title_changed: true }),
    ev("visual", { action: "error", tool: "show", error: "失敗", title: "失敗" }),
    ev("visual", { action: "show", visual_id: "v-cccccccc", kind: "svg", code: "<svg/>", lead: "サブ前", title: "サブ", parent: "a1" }),
    ev("result", { status: "completed" }),
  ];
  const lines = transcriptLines(events, NO_PATHS).map((l) => l.text);
  assert.ok(lines.includes(`[AI の図・記録 ${events[1].id}] "旧図前\\n\\n（図: 旧図）"`));
  assert.ok(lines.includes(`[AI の図・記録 ${events[8].id}] "新図前\\n\\n（図: 新図本）"`));
  assert.ok(!lines.some((l) => l.includes("失敗") || l.includes("サブ")));
});
