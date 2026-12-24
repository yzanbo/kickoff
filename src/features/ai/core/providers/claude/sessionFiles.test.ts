// Claude Code の会話記録のファイルを探す・直近の区切りだけ切り出す・ゴミ箱へ移す
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { onTestFinished, test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { copyForWorkplaceMove, findSessionFile, FORK_KEEP_SEGMENTS, listSessionFiles, readSessionHead, segmentStart, sessionFileInfo, trashSessions, trimToRecentSegments, workflowScriptOf, writeRecentSegments } from "./sessionFiles";
import { sidecarOf } from "./sidecar";

const SID = "11111111-1111-1111-1111-111111111111";
const line = (o: object) => JSON.stringify({ sessionId: SID, ...o });
const msg = (uuid: string, text = uuid) => line({ type: "user", uuid, message: { content: text } });
const boundary = (uuid: string) => line({ type: "system", subtype: "compact_boundary", uuid, parentUuid: null });

/** 記録のファイルを作る（root/<作業フォルダの名前>/<SID>.jsonl） */
function sessionFile(lines: string[], cwd = "/work/app") {
  const root = tempDir();
  const dir = join(root, cwd.replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${SID}.jsonl`);
  writeFileSync(path, lines.join("\n") + "\n");
  return { root, path };
}

test("分岐する位置の手前で、直近 keep 個（既定 3・子チャットは 1）の区切りが始まる位置から、位置の行の終わりまでを返す", async () => {
  const lines = [msg("a"), boundary("b1"), msg("c"), boundary("b2"), msg("d"), boundary("b3"), msg("e"), msg("f"), boundary("b4"), msg("g")];
  const { path } = sessionFile(lines);
  const text = readFileSync(path, "utf8");
  const slice = async (keep?: number) => {
    const range = await segmentStart(path, keep ?? FORK_KEEP_SEGMENTS, "f");
    assert.ok(range?.end);
    return text.slice(range.start, range.end);
  };
  // 位置（f）より後ろの区切り（b4）は数えない。既定は手前の b3・b2・b1 の 3 つ → b1 から f まで
  assert.equal(await slice(), [boundary("b1"), msg("c"), boundary("b2"), msg("d"), boundary("b3"), msg("e"), msg("f")].join("\n") + "\n");
  assert.equal(await slice(2), [boundary("b2"), msg("d"), boundary("b3"), msg("e"), msg("f")].join("\n") + "\n");
  // 子チャット: 最後の要約とそのあとだけ
  assert.equal(await slice(1), [boundary("b3"), msg("e"), msg("f")].join("\n") + "\n");
  // 位置を渡さなければ終わりから数える（終わりの位置は返さない）
  const fromEnd = await segmentStart(path, 2);
  assert.deepEqual(fromEnd && [text.slice(fromEnd.start, fromEnd.start + boundary("b3").length), fromEnd.end], [boundary("b3"), undefined]);
});

test("手前の区切りが足りない・位置が見つからないときは null（呼ぶ側は丸ごと写す）", async () => {
  const { path } = sessionFile([msg("a"), boundary("b1"), msg("c")]);
  assert.equal(await segmentStart(path, FORK_KEEP_SEGMENTS, "c"), null);
  assert.equal(await segmentStart(path, FORK_KEEP_SEGMENTS, "nothing"), null);
  assert.equal(await segmentStart(path, 2), null);
});

test("大きなファイルでも、読む塊の境目にかかった行を正しく読む", async () => {
  const pad = "x".repeat(5 << 20);
  const lines = [msg("a", pad), boundary("b1"), msg("c", pad), boundary("b2"), msg("d", pad), msg("e")];
  const { path } = sessionFile(lines);
  const range = await segmentStart(path, 2, "e");
  assert.ok(range);
  assert.equal(readFileSync(path, "utf8").slice(range.start, range.start + boundary("b1").length), boundary("b1"));
});

test("切り出した区切りを、sessionId の欄だけ別の ID にして同じフォルダに書く（本文に出てくる ID は変えない）", async () => {
  const lines = [msg("a"), boundary("b1"), msg("c", `前のセッション ${SID} の話`), boundary("b2"), msg("d"), msg("after")];
  const { path } = sessionFile(lines);
  const copy = await writeRecentSegments(path, SID, "d", 2);
  assert.ok(copy);
  assert.equal(join(copy.path, ".."), join(path, ".."));
  const written = readFileSync(copy.path, "utf8").trim().split("\n");
  assert.deepEqual(written.map((l) => JSON.parse(l).uuid), ["b1", "c", "b2", "d"]);
  assert.ok(written.every((l) => JSON.parse(l).sessionId === copy.sessionId));
  assert.equal(JSON.parse(written[1]).message.content, `前のセッション ${SID} の話`);
});

test("記録のファイルは作業フォルダから決まる場所を先に、なければすべてのプロジェクトのフォルダから探す", async () => {
  const { root, path } = sessionFile([msg("a")], "/somewhere/else");
  assert.equal(await findSessionFile(SID, ["/work/app", "/somewhere/else"], root), path);
  assert.equal(await findSessionFile(SID, ["/work/app"], root), path);
  assert.equal(await findSessionFile("22222222-2222-2222-2222-222222222222", ["/work/app"], root), null);
});

test("ワークフローのスクリプトは、会話のフォルダの中にあるものだけを返す", async () => {
  const { root, path } = sessionFile([msg("a")]);
  mkdirSync(join(sidecarOf(path), "workflows", "scripts"), { recursive: true });
  const script = join(sidecarOf(path), "workflows", "scripts", "a.js");
  writeFileSync(script, "");
  const find = (relative: string, id = SID) => workflowScriptOf(id, "/work/app", relative, root);
  assert.equal(await find("workflows/scripts/a.js"), script);
  assert.equal(await find("workflows/scripts/none.js"), null);
  assert.equal(await find(`../${SID}.jsonl`), null, "フォルダの外");
  assert.equal(await find("workflows/scripts/a.js", "22222222-2222-2222-2222-222222222222"), null);
});

test("ゴミ箱へ移すのは記録と、同じ名前のフォルダ（サブエージェントの記録など）。見つからないセッションは飛ばす", async () => {
  const { root, path } = sessionFile([msg("a")]);
  mkdirSync(path.replace(/\.jsonl$/, ""));
  const trashed: string[] = [];
  const moved = await trashSessions([SID, "33333333-3333-3333-3333-333333333333"], ["/work/app"], async (p) => void trashed.push(p), root);
  assert.equal(moved, 1);
  assert.deepEqual(trashed, [path, path.replace(/\.jsonl$/, "")]);
});

test("乗り換え: 終わりの直近 3 区切りだけを、発言の ID はそのまま・sessionId だけ新しい ID にして書く。区切りが足りなければ null", async () => {
  const lines = [msg("a"), boundary("b1"), msg("c"), boundary("b2"), msg("d"), boundary("b3"), msg("e"), line({ type: "file-history-snapshot", messageId: "e" })];
  const { path } = sessionFile(lines);
  const trimmed = await trimToRecentSegments(path, SID);
  assert.ok(trimmed);
  const written = readFileSync(trimmed.path, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(
    written.map((l) => l.uuid ?? l.type),
    ["b1", "c", "b2", "d", "b3", "e", "file-history-snapshot"],
  );
  assert.ok(written.every((l) => l.sessionId === trimmed.sessionId));
  assert.equal(trimmed.dropped, Buffer.byteLength(msg("a")) + 1);
  // 元は変えない
  assert.equal(readFileSync(path, "utf8"), lines.join("\n") + "\n");
  // 区切りが 2 つだけなら切るものがない
  const short = sessionFile([msg("a"), boundary("b1"), msg("c"), boundary("b2"), msg("d")]);
  assert.equal(await trimToRecentSegments(short.path, SID), null);
});

test("作業場所を移すとき: 直近 3 区切り（足りなければ丸ごと）を、発言の ID はそのまま・ファイルの控えの行は落として新しい ID のセッションに写す", async () => {
  const history = line({ type: "file-history-snapshot", messageId: "c", snapshot: {} });
  const delta = line({ type: "file-history-delta", messageId: "e", trackingPath: "/work/app/a.txt" });
  const long = sessionFile([msg("a"), boundary("b1"), msg("c"), history, boundary("b2"), msg("d"), boundary("b3"), msg("e"), delta, msg("f")]);
  mkdirSync(long.path.replace(/\.jsonl$/, ""));
  const copied = await copyForWorkplaceMove(long.path, SID);
  const written = readFileSync(copied.path, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(written.map((l) => l.uuid ?? l.type), ["b1", "c", "b2", "d", "b3", "e", "f"]);
  assert.ok(written.every((l) => l.sessionId === copied.sessionId));
  // 同じ名前のフォルダ（サブエージェントの記録など）も写す。元の記録とフォルダは残す
  assert.ok(existsSync(sidecarOf(copied.path)));
  assert.ok(existsSync(long.path) && existsSync(sidecarOf(long.path)));
  // 区切りが足りなければ丸ごと（控えは落とす）
  const short = sessionFile([msg("a"), history, boundary("b1"), msg("c")]);
  const whole = await copyForWorkplaceMove(short.path, SID);
  assert.deepEqual(readFileSync(whole.path, "utf8").trim().split("\n").map((l) => JSON.parse(l).uuid), ["a", "b1", "c"]);
});

test("記録の頭から作業フォルダと最初の自分の発言を読む（< で始まる知らせ・メタの行は飛ばす）。すべての記録の一覧", async () => {
  const lines = [
    line({ type: "system", cwd: "/work/app" }),
    line({ type: "user", isMeta: true, message: { content: "メタ" } }),
    line({ type: "user", message: { content: "<command-name>/clear</command-name>" } }),
    line({ type: "user", message: { content: [{ type: "text", text: "  ログインの不具合を直して  " }] } }),
  ];
  const { root, path } = sessionFile(lines);
  assert.deepEqual(await readSessionHead(path), { cwd: "/work/app", firstPrompt: "ログインの不具合を直して" });
  const all = await listSessionFiles(root);
  assert.equal(all.length, 1);
  assert.equal(all[0].sessionId, SID);
  assert.equal(all[0].firstPrompt, "ログインの不具合を直して");
  assert.equal((await sessionFileInfo(SID, ["/work/app"], root))?.file, path);
});

/** 長すぎるツールの結果の代わりに、続きの場所が書かれた行 */
const saved = (uuid: string, path: string) => line({ type: "user", uuid, message: { content: [{ type: "tool_result", content: `Full output saved to: ${path}` }] }, toolUseResult: { persistedOutputPath: path } });

test("乗り換え: 同じ名前のフォルダも写し、ツールの結果に書かれた続きの場所だけを新しいフォルダにする。元のフォルダは残す", async () => {
  const other = "/p/99999999-9999-9999-9999-999999999999/tool-results/o.txt";
  const place = `/p/${SID}/tool-results/a.txt`;
  const said = line({ type: "assistant", uuid: "said", message: { content: [{ type: "text", text: `${place} を読みます` }] } });
  const { path } = sessionFile([msg("a"), boundary("b1"), saved("c", place), boundary("b2"), said, msg("d", place), boundary("b3"), saved("e", other)]);
  const dir = sidecarOf(path);
  mkdirSync(join(dir, "tool-results"), { recursive: true });
  writeFileSync(join(dir, "tool-results", "a.txt"), "長い結果");
  mkdirSync(join(dir, "subagents", "workflows", "w1"), { recursive: true });
  writeFileSync(join(dir, "subagents", "agent-1.jsonl"), `${saved("s", place)}\n`);
  writeFileSync(join(dir, "subagents", "workflows", "w1", "agent-2.jsonl"), `${saved("s", place)}\n${said}\n`);
  writeFileSync(join(dir, "subagents", "agent-1.meta.json"), "{}");

  const trimmed = await trimToRecentSegments(path, SID);
  assert.ok(trimmed);
  const moved = place.replace(SID, trimmed.sessionId);
  const rows = readFileSync(trimmed.path, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const row = (uuid: string) => rows.find((r) => r.uuid === uuid);
  assert.equal(row("c").message.content[0].content, `Full output saved to: ${moved}`);
  assert.equal(row("c").toolUseResult.persistedOutputPath, moved);
  // 話した中身と、ほかの会話の続きの場所は変えない
  assert.equal(row("said").message.content[0].text, `${place} を読みます`);
  assert.equal(row("d").message.content, place);
  assert.equal(row("e").toolUseResult.persistedOutputPath, other);

  const copied = sidecarOf(trimmed.path);
  assert.equal(readFileSync(join(copied, "tool-results", "a.txt"), "utf8"), "長い結果");
  assert.equal(readFileSync(join(copied, "subagents", "agent-1.jsonl"), "utf8"), `${saved("s", moved)}\n`);
  assert.equal(readFileSync(join(copied, "subagents", "workflows", "w1", "agent-2.jsonl"), "utf8"), `${saved("s", moved)}\n${said}\n`);
  assert.deepEqual(readdirSync(join(copied, "subagents")).sort(), ["agent-1.jsonl", "agent-1.meta.json", "workflows"]);
  // 元のフォルダは変えない（元の会話を写した子チャットが指していることがある）
  assert.equal(readFileSync(join(dir, "subagents", "agent-1.jsonl"), "utf8"), `${saved("s", place)}\n`);
  assert.ok(existsSync(join(dir, "tool-results", "a.txt")));
});

test("乗り換え・作業場所の移動: フォルダを写せなければ、書きかけを消して投げる（元の会話を使い続ける）", async () => {
  const { path } = sessionFile([msg("a"), boundary("b1"), msg("c"), boundary("b2"), msg("d"), boundary("b3"), msg("e")]);
  const locked = join(sidecarOf(path), "tool-results");
  mkdirSync(locked, { recursive: true });
  chmodSync(locked, 0o000);
  onTestFinished(() => chmodSync(locked, 0o700));
  const before = readdirSync(join(path, "..")).sort();
  await assert.rejects(trimToRecentSegments(path, SID), /EACCES/);
  await assert.rejects(copyForWorkplaceMove(path, SID), /EACCES/);
  assert.deepEqual(readdirSync(join(path, "..")).sort(), before);
});
