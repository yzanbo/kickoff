import assert from "node:assert/strict";
import { test } from "vitest";
import { newReservation, type MoveReservation, type ReservedRow } from "@shared/chat/reservation";
import { makeQueuedMessage } from "@shared/chat/testing";
import type { QueueView } from "@/features/queue/ui/queueController";
import { aheadOfRow, overtakenBy, retryBody, sentBeforeMove, targetOf } from "./reservationModel";

const row = (patch: Partial<MoveReservation> = {}): ReservedRow => ({
  ...makeQueuedMessage("実装して"),
  id: "予約",
  move: { ...newReservation({ to: { kind: "new", branch: "feat/x", base: null, path: "/wt", label: "x" }, from: null, carry: true, new_chat: false, move_only: false }), ...patch },
});
const message = (id: string) => ({ ...makeQueuedMessage(id), id });
const view = (...messages: QueueView["messages"]): QueueView => ({ messages, stops: [], paused: false });

test("並べ替えで予約が追い越す指示だけを数える（予約を前へ・前の指示を後ろへ。予約が動かなければ 0）", () => {
  const list = view(message("1"), message("2"), row(), message("3"));
  assert.equal(overtakenBy(list, { op: "move", ids: ["予約"], to: "top" }), 2);
  assert.equal(overtakenBy(list, { op: "move", ids: ["予約"], to: { index: 1 } }), 1);
  assert.equal(overtakenBy(list, { op: "move", ids: ["1"], to: "bottom" }), 1);
  assert.equal(overtakenBy(list, { op: "move", ids: ["3"], to: "top" }), 0);
  assert.equal(overtakenBy(list, { op: "clear" }), 0);
  assert.equal(overtakenBy(view(message("1"), message("2")), { op: "move", ids: ["2"], to: "top" }), 0);
});

test("予約の後ろの指示を先に送ると、移る前の場所で動く（前の指示・移り終えた予約・新しいチャットは当たらない）", () => {
  const list = [message("1"), row(), message("2")];
  assert.deepEqual([sentBeforeMove(list, ["2"]), sentBeforeMove(list, ["1"])], [true, false]);
  // 用意に入ったあとは、移った先で頼む文のあとに動く
  for (const stage of ["making", "made", "moved"] as const) assert.equal(sentBeforeMove([row({ stage }), message("2")], ["2"]), false);
  // 起動し直した・片付けられなかった作りかけの予約は動いていないので、後ろの指示はいまの場所で始まる
  for (const wait of ["restarted", "failed"] as const) assert.equal(sentBeforeMove([row({ stage: "making", wait }), message("2")], ["2"]), true);
  assert.equal(sentBeforeMove([row({ new_chat: true }), message("2")], ["2"]), false);
  assert.equal(aheadOfRow(list, { id: "予約" }), 1);
});

test("やり直すときは、いまの予約と同じ移す先を送る。変更を持っていくのは新しいワークツリーのときだけ", () => {
  const { move } = row();
  assert.deepEqual(targetOf(move), { kind: "new", branch: "feat/x", base: null });
  assert.equal(targetOf({ ...move, to: { ...move.to, branch: null } }), null);
  assert.deepEqual(retryBody({ kind: "main" }, true), { to: { kind: "main" }, carry: false });
  assert.equal(retryBody({ kind: "new", branch: "a", base: null }, true).carry, true);
});
