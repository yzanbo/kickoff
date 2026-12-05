import assert from "node:assert/strict";
import { test } from "vitest";
import { eventSequence, makeAttachment } from "@shared/chat/testing";
import type { FileAttachment } from "@shared/chat/types";
import { inlineTail, TRANSCRIPT_INLINE_MAX, transcriptEvents, transcriptLines } from "./transcriptHandoff";
import { prepareTranscriptHandoff, type TranscriptFiles } from "./transcriptHandoffPrepare";

const NO_PATHS = new Map<string, string | null>();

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

/** 置いた文を覚える添付の口 */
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
  const prepared = await prepareTranscriptHandoff(files, 42, [old, last]);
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
  const all = await prepareTranscriptHandoff(files, 7, [user, answer]);
  assert.equal(all.created.length, 0);
  assert.match(all.context, /前の依頼[\s\S]*前の返答/);
  const none = await prepareTranscriptHandoff(files, 7, [user, answer], { after: answer.id });
  assert.match(none.context, /新しい会話はありません/);
  assert.doesNotMatch(none.context, /会話の記録です/);
  assert.equal(saved.size, 0);
});
