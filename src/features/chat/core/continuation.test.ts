// 時点までの会話の引き継ぎ方（写す・丸ごと写す・記録で引き継ぐ・最初から）と、子チャットが引き継ぐ範囲・区切りの置き直しのテスト
import assert from "node:assert/strict";
import { test } from "vitest";
import { eventSequence } from "@shared/chat/testing";
import type { ChatEvent, WorkplaceRef } from "@shared/chat/chatEvent";
import type { AgentProvider } from "@/features/ai/core/index";
import { continuationAt, copyPlanOf, keptBoundaries, settledEnd, type CopyAbility } from "./continuation";

const FORK: CopyAbility = { fork: true, copy: false };
const COPY: CopyAbility = { fork: false, copy: true };
const NONE: CopyAbility = { fork: false, copy: false };
const here: WorkplaceRef = { project_id: 1, worktree_path: null, branch: "main", dir: "/repo" };
const there: WorkplaceRef = { project_id: 1, worktree_path: "/wt", branch: "feat", dir: "/wt" };

/** 2 往復（丸ごとしか写せない AI の記録の形: 作業の終わりに message_id がないこともある） */
function twoTurns() {
  const ev = eventSequence();
  const u1 = ev("user", { text: "1" });
  const r1 = ev("result", { status: "completed", session_id: "s1", message_id: "m1" });
  const u2 = ev("user", { text: "2" });
  const r2 = ev("result", { status: "completed", session_id: "s1" });
  return { ev, events: [u1, r1, u2, r2] as ChatEvent[], u1, r1, u2, r2 };
}

test("時点を指して写せる AI は、いちばん近い最後まで終わった作業の終わりから写し、引き継ぐ会話がなければ最初から", () => {
  const { events, r1 } = twoTurns();
  assert.deepEqual(continuationAt(events, { end: 2, can: FORK, session: "s1" }), { kind: "fork", point: { session_id: "s1", message_id: "m1" }, through: r1.id });
  assert.deepEqual(continuationAt(events, { end: 0, can: FORK, session: "s1" }), { kind: "fresh" });
  // コンテキストを消去したあとの最初の発言からは、最初から
  const { ev, events: more } = twoTurns();
  const withClear = [...more, ev("context_cleared", {}), ev("user", { text: "3" })];
  assert.deepEqual(continuationAt(withClear, { end: 5, can: FORK, session: null }), { kind: "fresh" });
});

test("丸ごとしか写せない AI は、いまのセッションの最後の時点だけ丸ごと写し、ほかの時点は記録で引き継ぐ", () => {
  const { ev, events, r1, r2 } = twoTurns();
  // 最後の作業の終わりからの分岐・子チャット: 丸ごと写す（message_id がなくてよい）
  assert.deepEqual(continuationAt(events, { end: 4, can: COPY, session: "s1" }), { kind: "copy", session_id: "s1", through: r2.id });
  // 途中の時点からの分岐・巻き戻し: セッションにそれより後のやり取りがあるので記録で
  assert.deepEqual(continuationAt(events, { end: 2, can: COPY, session: "s1" }), { kind: "transcript", through: r1.id });
  // いまのセッションでない（コンテキストを消去した・ほかの会話を指す）なら記録で
  assert.deepEqual(continuationAt(events, { end: 4, can: COPY, session: "s2" }), { kind: "transcript", through: r2.id });
  // 親が作業中（最後の終わりのあとに発言がある）なら、終わったところまでを記録で
  const busy = [...events, ev("user", { text: "3" })];
  assert.deepEqual(continuationAt(busy, { end: settledEnd(busy), can: COPY, session: "s1" }), { kind: "transcript", through: r2.id });
  // 写せない AI は、どの時点も記録で
  assert.deepEqual(continuationAt(events, { end: 4, can: NONE, session: "s1" }), { kind: "transcript", through: r2.id });
});

test("時点より後に区切りがあれば、どの AI も記録で引き継ぐ。区切りのあとに終わった作業がなくても記録で", () => {
  const { ev, events, r1, r2 } = twoTurns();
  const switched = [...events, ev("provider_switched", { from: "claude", to: "codex" })];
  assert.deepEqual(continuationAt(switched, { end: 2, can: FORK, session: null }), { kind: "transcript", through: r1.id });
  const moved = [...events, ev("workplace_moved", { from: here, to: there, reason: "user", session_id: "s9", message_id: "m1" })];
  assert.deepEqual(continuationAt(moved, { end: 4, can: FORK, session: "s9" }), { kind: "transcript", through: r2.id });
  // 区切りのあとの最初の発言へ巻き戻す: AI を替えた区切りより前の会話はいまのセッションにないので記録で
  const after = [...switched, ev("user", { text: "3" })];
  assert.equal(continuationAt(after, { end: 5, can: FORK, session: "c1" }).kind, "transcript");
  // 作業場所を移した区切りの、移したあとの起点からは写せる
  const afterMove = [...moved, ev("user", { text: "3" })];
  assert.deepEqual(continuationAt(afterMove, { end: 5, can: FORK, session: "s9" }), { kind: "fork", point: { session_id: "s9", message_id: "m1" }, through: moved[4].id });
});

test("ほかのチャットから記録で引き継いだだけの子チャットも、引き継ぐ会話があるものとして記録で渡す", () => {
  const ev = eventSequence();
  const notice = ev("notice", { message: "親の会話を引き継いで始めました" });
  const handoff = ev("transcript_handoff", { context: "親の記録", from_chat_id: 1 });
  const user = ev("user", { text: "子の質問" });
  assert.deepEqual(continuationAt([notice, handoff, user], { end: 2, can: FORK, session: null }), { kind: "transcript", through: handoff.id });
  // このチャットの記録から作った引き継ぎ（巻き戻し・分岐）だけなら、会話ではない
  const own = ev("transcript_handoff", { context: "自分の記録" });
  assert.deepEqual(continuationAt([notice, own, user], { end: 2, can: FORK, session: null }), { kind: "fresh" });
});

test("親の会話を写して始めた子チャットの最初の発言へは、写した親の会話を記録で引き継ぐ（最初からにしない）", () => {
  const ev = eventSequence();
  const notice = ev("notice", { message: "親の会話を引き継いで始めました" });
  const copied = ev("conversation_copied", { from_chat_id: 1, through: 99 });
  const user = ev("user", { text: "子の質問" });
  const end = ev("result", { status: "completed", session_id: "fork-1", message_id: "m2" });
  const events = [notice, copied, user, end];
  for (const can of [FORK, COPY, NONE]) assert.deepEqual(continuationAt(events, { end: 2, can, session: "fork-1" }), { kind: "transcript", through: copied.id });
  // 最初の作業の終わりからは、写したセッションのまま写せる
  assert.deepEqual(continuationAt(events, { end: 4, can: FORK, session: "fork-1" }), { kind: "fork", point: { session_id: "fork-1", message_id: "m2" }, through: end.id });
  // 印より後にコンテキストを消去していれば、引き継ぐ会話はない
  const cleared = [...events, ev("context_cleared", {}), ev("user", { text: "消去のあと" })];
  assert.deepEqual(continuationAt(cleared, { end: 5, can: FORK, session: null }), { kind: "fresh" });
});

test("子チャットが引き継ぐ範囲: 作業中なら、その作業を始めた発言の手前まで。作業していなければ最後まで", () => {
  const { ev, events } = twoTurns();
  assert.equal(settledEnd(events), 4);
  const moved = ev("workplace_moved", { from: here, to: there, reason: "user" });
  assert.equal(settledEnd([...events, moved]), 5);
  assert.equal(settledEnd([...events, moved, ev("user", { text: "3" }), ev("text", { text: "途中" })]), 5);
  assert.equal(settledEnd([ev("user", { text: "最初" })]), 0);
});

test("区切りの置き直し: 起点と引き継ぎを外した写しにし、区切りでない記録は置かない", () => {
  const ev = eventSequence();
  const events = [
    ev("user", { text: "1" }),
    ev("workplace_moved", { from: here, to: there, reason: "ai", carried: true, session_id: "s2", message_id: "m1", handoff_context: "記録", handoff_attachments: [] }),
    ev("result", { status: "completed", session_id: "s2", message_id: "m2" }),
    ev("provider_switched", { from: "claude", to: "codex", handoff_context: "記録", handoff_status: "delivered", queued_ids: ["q"] }),
  ];
  assert.deepEqual(keptBoundaries(events, 1), [
    { type: "workplace_moved", from: here, to: there, reason: "ai", carried: true, replayed: true },
    { type: "provider_switched", from: "claude", to: "codex" },
  ]);
  assert.deepEqual(keptBoundaries(events, 4), []);
});

test("写す手段: CLI を動かして写す AI は信頼の門を通るときだけ写し、作業と同じ MCP を止める。会話記録のファイルを写すだけの AI は門によらず写す", () => {
  const fork = async () => "f";
  const hold = { message: "信頼するか決めるまで、AI は始められません", awaits: true };
  const stopped = [{ file: ".mcp.json", name: "db" }];
  const provider = (p: Partial<AgentProvider>) => p as AgentProvider;
  assert.deepEqual(copyPlanOf(provider({ fork }), { hold: null, stopped }), { can: FORK, stoppedMcps: stopped });
  assert.deepEqual(copyPlanOf(provider({ fork }), { hold, stopped: [] }), { can: NONE, stoppedMcps: [] });
  assert.deepEqual(copyPlanOf(provider({ copySession: fork }), { hold: null, stopped: [] }), { can: COPY, stoppedMcps: [] });
  assert.deepEqual(copyPlanOf(provider({ copySession: fork }), { hold, stopped: [] }), { can: NONE, stoppedMcps: [] });
  assert.deepEqual(copyPlanOf(provider({ fork, copiesFilesOnly: true }), { hold, stopped: [] }), { can: FORK, stoppedMcps: [] });
});
