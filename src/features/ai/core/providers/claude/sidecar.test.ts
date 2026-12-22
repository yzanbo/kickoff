// 会話を写すときの行の書き換え: 行を壊さない・書けないときに投げて書きかけを残さない・Claude Code が書いた場所だけを変える
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { onTestFinished, test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { trimToRecentSegments } from "./sessionFiles";
import { relinkToolResults, rewriteLines, sidecarOf } from "./sidecar";

const SID = "11111111-1111-1111-1111-111111111111";
const NEW = "22222222-2222-2222-2222-222222222222";
const place = (id: string) => `/p/${id}/tool-results/a.txt`;
const line = (o: object) => JSON.stringify({ sessionId: SID, ...o });
const boundary = (uuid: string) => line({ type: "system", subtype: "compact_boundary", uuid });
const toolResult = line({ type: "user", uuid: "r", message: { content: [{ type: "tool_result", content: place(SID) }] } });

/** 区切りが 3 つあり、乗り換えられる会話（同じ名前のフォルダに、書き換えの要るサブエージェントの記録を置く） */
function longSession() {
  const path = join(tempDir(), `${SID}.jsonl`);
  writeFileSync(path, [line({ type: "user", uuid: "a" }), boundary("b1"), boundary("b2"), boundary("b3"), toolResult].join("\n") + "\n");
  mkdirSync(join(sidecarOf(path), "subagents"), { recursive: true });
  writeFileSync(join(sidecarOf(path), "subagents", "agent-1.jsonl"), `${toolResult}\n`);
  return path;
}

test("行は改行だけで分ける: U+2028・U+2029 を含む行と、読む塊をまたぐ長い行を壊さない（終わりの改行がなくても最後の行を写す）", async () => {
  const dir = tempDir();
  const lines = [line({ text: "前\u2028後\u2029終わり" }), line({ text: "あ".repeat(200_000) }), "", line({ text: "最後" })];
  writeFileSync(join(dir, "from"), lines.join("\n"));
  await rewriteLines(join(dir, "from"), join(dir, "to"), (l) => l);
  assert.equal(readFileSync(join(dir, "to"), "utf8"), lines.filter(Boolean).join("\n") + "\n");
});

test("書けなければ投げる（書く先がもうある・書く先のフォルダがない）", async () => {
  const dir = tempDir();
  writeFileSync(join(dir, "from"), "1\n2\n");
  writeFileSync(join(dir, "to"), "前からある");
  await assert.rejects(rewriteLines(join(dir, "from"), join(dir, "to"), (l) => l), /EEXIST/);
  assert.equal(readFileSync(join(dir, "to"), "utf8"), "前からある");
  await assert.rejects(rewriteLines(join(dir, "from"), join(dir, "none", "to"), (l) => l), /ENOENT/);
});

test("乗り換えの途中で書けなくなったら、書きかけを消して投げ、元の会話を残す", async () => {
  // 会話の本体を書けない
  const path = longSession();
  const before = readFileSync(path, "utf8");
  chmodSync(join(path, ".."), 0o500);
  onTestFinished(() => chmodSync(join(path, ".."), 0o700));
  await assert.rejects(trimToRecentSegments(path, SID), /EACCES/);
  assert.equal(readFileSync(path, "utf8"), before);
  // 本体は書けたが、写したサブエージェントの記録を書き換えられない
  const second = longSession();
  writeFileSync(join(sidecarOf(second), "subagents", "agent-1.jsonl.kickoff-tmp"), "");
  const files = readdirSync(join(second, "..")).sort();
  await assert.rejects(trimToRecentSegments(second, SID), /EEXIST/);
  assert.deepEqual(readdirSync(join(second, "..")).sort(), files);
});

test("大きな出力の場所を書き換えるのは、ツールの結果・圧縮の要約・添付の行だけ（話した中身と AI の返答は変えない）", () => {
  const text = `続きは ${place(SID)} にあります`;
  const moved = [
    toolResult,
    line({ type: "user", isCompactSummary: true, message: { content: text } }),
    line({ type: "attachment", attachment: { type: "compact_file_reference", filename: place(SID) } }),
  ];
  for (const l of moved) assert.equal(relinkToolResults(l, SID, NEW), l.replaceAll(place(SID), place(NEW)));
  const same = [
    line({ type: "user", message: { content: text } }),
    line({ type: "assistant", message: { content: [{ type: "thinking", thinking: text, signature: "s" }] } }),
    `壊れた行 ${place(SID)}`,
  ];
  for (const l of same) assert.equal(relinkToolResults(l, SID, NEW), l);
});
