import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import type { ReservationRefusal } from "@shared/chat/reservation";
import { makeChat } from "@shared/chat/testing";
import { loadKnownChats } from "@/features/chat/ui/testing";
import { cancellableCountOf, reservationsIn } from "./reservedChats";

const OLD = { archived_at: "2026-12-01T00:00:00Z" };

/** 1 の下に 2（その下にしまった 3）・4 の下に 5 */
async function setup(chat_ids: number[], refusals: ReservationRefusal[] = []) {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ chat_ids, refusals }), { headers: { "content-type": "application/json" } }));
  onTestFinished(() => void vi.unstubAllGlobals());
  await loadKnownChats([makeChat(1), makeChat(2, { parent_chat_id: 1 }), makeChat(4), makeChat(5, { parent_chat_id: 4 })], [makeChat(3, { ...OLD, parent_chat_id: 2 })]);
}

test("子孫の予約も数える。しまったものは、頼んだときだけ数える", async () => {
  await setup([2, 3, 5]);
  assert.deepEqual(await reservationsIn([{ id: 1 }]), { cancellable: 1, refused: null });
  assert.deepEqual(await reservationsIn([{ id: 1 }], { archived: true }), { cancellable: 2, refused: null });
  assert.deepEqual(await reservationsIn([{ id: 1 }, { id: 4 }]), { cancellable: 2, refused: null });
});

test("家系のどれかが作業中・用意中なら、その家系の予約は数えない（コアがどれもやめずに断るため）。1 件だけなら、聞く前に理由を投げる", async () => {
  await setup([2, 5], [{ chat_id: 1, reason: "busy" }]);
  assert.deepEqual(await reservationsIn([{ id: 1 }, { id: 4 }]), { cancellable: 1, refused: "busy" });
  assert.equal(await cancellableCountOf([{ id: 1 }, { id: 4 }]), 1);
  await assert.rejects(cancellableCountOf([{ id: 1 }]), /子チャットが作業中/);
  await assert.rejects(cancellableCountOf([{ id: 1 }], { archived: true }), /子チャットが作業中/);
  // 親が作業中でも、子だけを操作するなら断られない
  assert.equal(await cancellableCountOf([{ id: 2 }]), 1);
});

test("予約のない家系の作業中は、ここでは断らない（予約を取りやめるものがなく、いつもの確かめに任せる）", async () => {
  await setup([5], [{ chat_id: 4, reason: "preparing" }]);
  assert.deepEqual(await reservationsIn([{ id: 1 }]), { cancellable: 0, refused: null });
  await assert.rejects(cancellableCountOf([{ id: 4 }]), /［やめる］を押してから/);
});
