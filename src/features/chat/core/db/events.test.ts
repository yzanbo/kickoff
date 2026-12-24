import assert from "node:assert/strict";
import { test } from "vitest";
import { testStore } from "@/app/core/testing/testStore";
import { AI_SHOW_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { visualIdLine } from "@shared/chat/visualEvent";
import { makeAttachment } from "@shared/chat/testing";
import { indexCacheOf } from "../chatIndexCache";

/** 記録を足したチャット（ほかのチャットの記録も混ぜる） */
function seeded() {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const other = store.chats.create({ project_id: project.id, provider: "claude", title: "d", status: "completed" });
  const add = store.events.add.bind(store.events);
  const ids = [
    add(chat.id, { type: "user", text: "はじめ", message_uuid: "u1" }).id,
    add(chat.id, { type: "tool_use", id: "t1", name: "Write", input: { file_path: "a.ts", content: "長い中身" } }).id,
    add(chat.id, { type: "text", text: "サブの答え", parent: "t0" }).id,
    add(chat.id, { type: "tool_result", tool_use_id: "t1", content: "visual: v1", is_error: false }).id,
    add(chat.id, { type: "text", text: "答え" }).id,
    add(chat.id, { type: "result", status: "completed", session_id: "s1" }).id,
    add(chat.id, { type: "user", text: "つぎ", message_uuid: "u2" }).id,
    add(chat.id, { type: "result", status: "failed" }).id,
  ];
  add(other.id, { type: "user", text: "ほか", message_uuid: "u3" });
  return { store, chat, ids };
}

test("list: 範囲・種類・ID・件数・向き・サブエージェントを外す・ツールの引数を空にする、を組み合わせて読む（ほかのチャットは読まない）", () => {
  const { store, chat, ids } = seeded();
  const e = store.events;
  const idsOf = (list: { id: number }[]) => list.map((x) => ids.indexOf(x.id));
  assert.deepEqual(idsOf(e.list(chat.id)), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(idsOf(e.list(chat.id, { after: ids[1], before: ids[5] })), [2, 3, 4]);
  assert.deepEqual(idsOf(e.list(chat.id, { from: ids[1], to: ids[3] })), [1, 2]);
  assert.deepEqual(idsOf(e.list(chat.id, { types: ["user"], after: ids[0], limit: 1 })), [6]);
  assert.deepEqual(idsOf(e.list(chat.id, { desc: true, limit: 2 })), [7, 6]);
  assert.deepEqual(idsOf(e.list(chat.id, { ids: [ids[7], ids[0], ids[3]] })), [0, 3, 7]);
  assert.deepEqual(idsOf(e.list(chat.id, { ids: [ids[7], ids[0], ids[3]], desc: true, limit: 2 })), [7, 3]);
  assert.deepEqual(idsOf(e.list(chat.id, { types: ["user", "text"], mainOnly: true })), [0, 4, 6]);
  const light = e.list(chat.id, { types: ["tool_use"], light: true })[0];
  assert.deepEqual(light.type === "tool_use" && light.data, { id: "t1", name: "Write", input: {} });
  // 名前の付いた読み取りは、汎用の `list` と同じものを返す
  assert.deepEqual(e.before(chat.id, ids[5], 2), e.list(chat.id, { from: ids[3], to: ids[5] }));
  assert.deepEqual(e.before(chat.id, null, 2), e.list(chat.id, { after: ids[5] }));
  assert.deepEqual(idsOf(e.mainTexts(chat.id, ids[6])), [0, 4]);
  // mainTexts はメインの visual(show / update) も code を空にして返し、error と parent 付きは除外する
  const vShow = e.add(chat.id, { type: "visual", action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg>big</svg>", lead: "前文", title: "題" });
  const vUpd = e.add(chat.id, { type: "visual", action: "update", visual_id: "v-11111111", code: "<svg>big2</svg>", title: "題改", title_changed: true });
  e.add(chat.id, { type: "visual", action: "error", tool: "show", error: "失敗", code: "<svg>err</svg>" });
  e.add(chat.id, { type: "visual", action: "show", visual_id: "v-22222222", kind: "svg", code: "<svg/>", lead: "サブ", parent: "t0" });
  const afterTexts = e.mainTexts(chat.id, Number.MAX_SAFE_INTEGER);
  assert.deepEqual(afterTexts.filter((x) => x.type === "visual").map((x) => [x.id, x.type === "visual" && "code" in x.data ? x.data.code : undefined]), [
    [vShow.id, ""],
    [vUpd.id, ""],
  ]);
  assert.deepEqual(e.workplaceMoves(chat.id), []);
});

test("latestId・exists・latestResult: 種類・メインの返答・範囲で絞り、なければ null / false", () => {
  const { store, chat, ids } = seeded();
  const e = store.events;
  assert.equal(e.latestId(chat.id), ids[7]);
  assert.equal(e.latestId(chat.id, { type: "user" }), ids[6]);
  assert.equal(e.latestId(chat.id, { type: "user", before: ids[6] }), ids[0]);
  assert.equal(e.latestId(chat.id, { mainText: true }), ids[4]);
  assert.equal(e.latestId(chat.id, { type: ["error"], mainText: true }), ids[4]);
  assert.equal(e.latestId(chat.id, { type: "compact" }), null);
  assert.equal(e.latestUnreadId(chat.id), ids[7]);
  assert.equal(e.exists(chat.id, { type: "user" }), true);
  assert.equal(e.exists(chat.id, { after: ids[6], type: "user" }), false);
  assert.equal(e.exists(chat.id, { id: ids[2] }), true);
  assert.equal(e.exists(chat.id, { id: ids[7] + 1 }), false);
  assert.equal(e.exists(chat.id, { from: ids[7] + 1 }), false);
  assert.equal(e.latestResult(chat.id)?.id, ids[7]);
  assert.equal(e.latestResult(chat.id, { withSession: true })?.id, ids[5]);
  assert.equal(e.latestResult(chat.id, { before: ids[5] }), null);
});

test("uploadsInUse: 候補の添付のうち、記録（発言・回答・AI の交代・引き継ぎ）か出す箱が使っているものを 1 回の読み取りで返す（ゴミ箱のチャットも数える）", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const [a, b, c, d, e, f] = ["aaaaaaaa", "bbbbbbbb", "cccccccc", "dddddddd", "eeeeeeee", "ffffffff"].map((h) => `${h}-0000-4000-8000-000000000000`);
  store.events.add(chat.id, { type: "user", text: "見て", attachments: [makeAttachment(a)], message_uuid: "u1" });
  store.events.add(chat.id, { type: "provider_switched", from: "claude", to: "codex", handoff_attachments: [makeAttachment(b)] });
  const place = { project_id: project.id, worktree_path: null, branch: null, dir: "/tmp/p" };
  store.events.add(chat.id, { type: "workplace_moved", from: place, to: place, reason: "user", handoff_context: "記録", handoff_attachments: [makeAttachment(e)] });
  store.events.add(chat.id, { type: "transcript_handoff", context: "記録", attachments: [makeAttachment(f)] });
  // ツールの結果の中の同じ形の文字は数えない
  store.events.add(chat.id, { type: "tool_result", tool_use_id: "t1", content: d, is_error: false });
  store.outbox.save(chat.id, { now: [], later: [{ id: "q1", text: "", options: {}, attachments: [makeAttachment(c)], created_at: "2026-11-22T00:00:00.000Z" }], stops: [], paused: false });
  assert.deepEqual([...store.events.uploadsInUse([a, b, c, d, e, f])].sort(), [a, b, c, e, f]);
  assert.ok(store.events.uploadIdsIn([chat.id]).has(e), "作業場所を移した引き継ぎの長文も、チャットを消すときの片付けの候補");
  assert.ok(store.events.uploadIdsIn([chat.id]).has(f), "記録での引き継ぎの長文も、チャットを消すときの片付けの候補");
  assert.deepEqual([...store.events.uploadsInUse([])], []);
});

test("pendingTranscriptHandoff: 記録で引き継ぐ文（作業場所を移して新しい会話にした区切り・記録での引き継ぎ）は、そのあと最後まで終わった作業・AI の交代・コンテキストの消去があるまで返す（失敗した作業では外さない。新しい方を渡す）", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "gemini" });
  const chat = store.chats.create({ project_id: project.id, provider: "gemini", title: "c", status: "completed" });
  const place = { project_id: project.id, worktree_path: null, branch: null, dir: "/tmp/p" };
  const moved = (context?: string) => store.events.add(chat.id, { type: "workplace_moved", from: place, to: place, reason: "user", ...(context ? { handoff_context: context } : {}) });
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, null);
  moved("記録 1");
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, "記録 1");
  // 新しい会話の前にもう一度移した（会話がないので引き継ぎを作らない）: 前の区切りの文を渡す
  moved();
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, "記録 1");
  store.events.add(chat.id, { type: "result", status: "completed", local_command: true, session_id: "s2" });
  assert.ok(store.events.pendingWorkplaceMove(chat.id));
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, "記録 1");
  store.events.add(chat.id, { type: "result", status: "completed", compact: true, session_id: "s2" });
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, "記録 1", "圧縮だけの実行には添えていない");
  store.events.add(chat.id, { type: "result", status: "failed", session_id: "s2" });
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, "記録 1");
  store.events.add(chat.id, { type: "result", status: "completed", session_id: "s2" });
  assert.equal(store.events.pendingWorkplaceMove(chat.id), null);
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, null);
  moved("記録 2");
  store.events.add(chat.id, { type: "provider_switched", from: "gemini", to: "claude" });
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, null, "AI を替えたら、替えた先の引き継ぎに任せる");
  moved("記録 3");
  store.events.add(chat.id, { type: "context_cleared" });
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, null);
  // 巻き戻し・分岐・子チャットで記録で引き継いだ: 新しい方を渡し、最後まで終わったら外す
  moved("記録 4");
  store.events.add(chat.id, { type: "transcript_handoff", context: "記録 5" });
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, "記録 5");
  store.events.add(chat.id, { type: "result", status: "failed", session_id: "s3" });
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, "記録 5");
  store.events.add(chat.id, { type: "result", status: "completed", session_id: "s3" });
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, null);
});

test("finishedWorkIds: 失敗・手元のコマンド・圧縮だけの実行は、最後まで終わった作業に数えない。AI の交代や会話の消去では途切れない", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const result = (over: object = {}) => store.events.add(chat.id, { type: "result", status: "completed", session_id: "s", ...over }).id;
  const first = result();
  result({ status: "failed" });
  result({ local_command: true });
  result({ compact: true });
  store.events.add(chat.id, { type: "context_cleared" });
  store.events.add(chat.id, { type: "provider_switched", from: "claude", to: "codex" });
  assert.deepEqual(store.events.finishedWorkIds(chat.id, first), []);
  const last = result();
  assert.deepEqual(store.events.finishedWorkIds(chat.id, first), [last]);
  assert.deepEqual(store.events.finishedWorkIds(chat.id, 0), [first, last]);
});

test("setParent: parent が空の記録だけを更新し、索引キャッシュの破棄と結果返却を行う", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "running" });
  const vis = store.events.add(chat.id, { type: "visual", action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", lead: "図" });
  const tail = store.events.add(chat.id, { type: "result", status: "completed" });
  const cache = indexCacheOf(store);
  const noCtx = { approvalCallIds: [], backgroundCallIds: [] };
  const before = cache.index(chat.id, tail.id + 1, noCtx);
  assert.equal(before[0].type === "visual" ? before[0].data.parent : undefined, undefined);

  const updated = store.events.setParent(chat.id, vis.id, "visual", "agent-1");
  assert.equal(updated?.type === "visual" ? updated.data.parent : undefined, "agent-1");
  assert.equal(store.events.setParent(chat.id, vis.id, "visual", "agent-2"), null, "すでに parent がある記録は上書きしない");
  const after = cache.index(chat.id, tail.id + 1, noCtx);
  assert.equal(after[0].type === "visual" ? after[0].data.parent : undefined, "agent-1");
});

test("conversation: visual と過去図ツールは code を省いて返し、過去図に対応するメインの tool_result だけを ID 順に統合する", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "conv", status: "completed" });
  store.events.add(chat.id, { type: "user", text: "描いて", message_uuid: "u1" });
  store.events.add(chat.id, { type: "tool_use", id: "read1", name: "Read", input: { file_path: "/tmp/a.ts" } });
  store.events.add(chat.id, { type: "tool_result", tool_use_id: "read1", content: "通常結果", is_error: false });
  store.events.add(chat.id, { type: "tool_use", id: "oldv", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", code: "<svg>BIG</svg>", lead: "旧", title: "旧題" } });
  store.events.add(chat.id, { type: "tool_result", tool_use_id: "oldv", content: visualIdLine("v-aaaaaaaa"), is_error: false });
  store.events.add(chat.id, { type: "visual", action: "show", visual_id: "v-bbbbbbbb", kind: "svg", code: "<svg>BIG2</svg>", lead: "新", title: "新題" });

  const conv = store.events.conversation(chat.id);
  const readUse = conv.find((e) => e.type === "tool_use" && e.data.id === "read1");
  assert.deepEqual(readUse?.type === "tool_use" ? readUse.data.input : undefined, {});
  const oldUse = conv.find((e) => e.type === "tool_use" && e.data.id === "oldv");
  assert.deepEqual(oldUse?.type === "tool_use" ? oldUse.data.input : undefined, { kind: "svg", lead: "旧", title: "旧題" });
  const vis = conv.find((e) => e.type === "visual");
  assert.equal(vis?.type === "visual" && "code" in vis.data ? vis.data.code : undefined, "");
  assert.equal(conv.some((e) => e.type === "tool_result" && e.data.tool_use_id === "read1"), false);
  assert.equal(conv.some((e) => e.type === "tool_result" && e.data.tool_use_id === "oldv"), true);
});
