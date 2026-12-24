import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import type { DbDisconnectResult } from "@shared/database/api";
import type { DbConnection } from "@shared/database/types";
import { setAskHost } from "@/foundation/ui/kit/ask";
import { connectionCuts, disconnectConnection, dropLostTransactions, isSqlPending, setSqlPending } from "./sqlSessions";

const connection = (id: number) => ({ id, name: "手元の DB" }) as DbConnection;

/** 切る頼みに順に答え（Error なら失敗）、頼みが届いたときの切った回数を返す */
function disconnecting(id: number, ...replies: (DbDisconnectResult | Error)[]) {
  const counted: number[] = [];
  vi.stubGlobal("fetch", async () => {
    counted.push(connectionCuts(id));
    const reply = replies.shift();
    assert.ok(reply, "応答を決めていない");
    return reply instanceof Error ? Response.json({ error: reply.message }, { status: 400 }) : Response.json(reply);
  });
  return counted;
}

/** 「取り消して切りますか？」に答え、聞いている間の切った回数を返す */
function answering(id: number, ok: boolean) {
  const counted: number[] = [];
  setAskHost((req) => {
    if (req.kind !== "confirm") return;
    counted.push(connectionCuts(id));
    req.resolve(ok, [], "");
  });
  onTestFinished(() => setAskHost(undefined));
  return counted;
}

const refused: DbDisconnectResult = { disconnected: false, pending_sessions: ["a"] };

test("disconnectConnection: 頼む前に数える（切ると、流している文は答えの前に失敗で返る）", async () => {
  const sent = disconnecting(9101, { disconnected: true, pending_sessions: [] });
  await disconnectConnection(1, connection(9101));
  assert.deepEqual(sent, [1]);
  assert.equal(connectionCuts(9101), 1);
});

test("disconnectConnection: 取り消して切るか聞いている間は数えない（数えると、その間に終わった文が次の流し直しへ進まない）", async () => {
  const sent = disconnecting(9102, refused, { disconnected: true, pending_sessions: ["a"] });
  const asked = answering(9102, true);
  await disconnectConnection(1, connection(9102));
  assert.deepEqual({ sent, asked }, { sent: [1, 1], asked: [0] });
  assert.equal(connectionCuts(9102), 1);
});

test("disconnectConnection: やめた・切れなかったら数えない", async () => {
  disconnecting(9103, refused);
  answering(9103, false);
  await disconnectConnection(1, connection(9103));
  assert.equal(connectionCuts(9103), 0);
  setAskHost((req) => {
    if (req.kind === "confirm") req.resolve(true, [], "");
  });
  const sent = disconnecting(9103, new Error("ワーカーが答えません"));
  await disconnectConnection(1, connection(9103));
  assert.deepEqual([sent, connectionCuts(9103)], [[1], 0]);
});

test("dropLostTransactions: このウィンドウで「コミットしていない」印の付いたタブだけ印を外し、その数を返す", () => {
  setSqlPending("lost-1", true);
  setSqlPending("lost-2", true);
  assert.equal(dropLostTransactions(["lost-1", "ほかのウィンドウのタブ"]), 1);
  assert.deepEqual([isSqlPending("lost-1"), isSqlPending("lost-2")], [false, true]);
  setSqlPending("lost-2", false);
});
