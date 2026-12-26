// 使用容量の画面からチャットの記録を消す: 確かめに出すもの・ゴミ箱に入れる・完全に消す・残す理由・予約の取りやめ
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "vitest";
import type { ReservedRow } from "@shared/chat/reservation";
import type { StorageRemoveHow } from "@shared/storage/types";
import { setup, until } from "@/app/core/testing/testServer";
import { checkStorage, removeFromStorage } from "@/features/storage/core/testing";
import { draftFate } from "./recordRemoval";

type Setup = ReturnType<typeof open>;

function open() {
  const t = setup({ features: ["chat"] });
  const chat = (title: string, parent?: number) => {
    const made = t.store.chats.create({ project_id: t.project.id, title, provider: "claude", status: "completed", ...(parent === undefined ? {} : { parent_chat_id: parent }) });
    t.store.events.add(made.id, { type: "user", text: title, message_uuid: randomUUID() });
    return made;
  };
  return { ...t, chat };
}
const check = (t: Setup, ...ids: number[]) => checkStorage(t, "chat.records", ids);
const remove = (t: Setup, how: StorageRemoveHow, ids: number[], between?: () => unknown) => removeFromStorage(t, "chat.records", how, ids, { between });
const trashed = (t: Setup) => t.store.trash.list(t.project.id).map((i) => i.label);

/** 用意に失敗して待っている予約を付ける（取りやめると、作りかけの片付けが note を返す） */
async function reserve(t: Setup, chatId: number, note: string | null) {
  t.assembled.apis.chat.provideReservedMover({
    plan: async () => ({ to: { kind: "new", branch: "feat/x", base: null, path: "/nowhere/x", label: "新しいワークツリー（feat/x）" }, from: null, carry: false }),
    run: async (_chat, _move, hooks) => {
      hooks.save({ work: { made: true } });
      throw new Error("作れません");
    },
    cleanup: async () => ({ note, done: true }),
    leave: async () => "",
  });
  await t.runner.reserveMove(chatId, { to: { kind: "new", branch: "feat/x", base: null }, carry: false }, () => ({ text: "移ったら続けて" }));
  await until(() => t.runner.reservationOf(chatId)?.move.wait === "failed" && !t.runner.isBusy(chatId));
}

test("ゴミ箱に入れる・完全に消す: 子チャットも一緒に消え、先にゴミ箱に入れた子も完全に消すと消える", async () => {
  const t = open();
  const [parent, other] = [t.chat("親"), t.chat("ほか")];
  const [child, gone] = [t.chat("子", parent.id), t.chat("先に消した子", parent.id)];
  assert.equal((await t.api("DELETE /api/chats/:chatId", { params: { chatId: gone.id } })).status, 200);
  const { notes } = await check(t, parent.id);
  assert.deepEqual(notes.map((n) => n.text), ["子チャット 1 個も一緒に消えます。", "完全に消すと、先にゴミ箱に入れた子チャット 1 件も、一緒に消えます。", "完全に消すと、AI の会話記録・添付・ファイルの控えのうち、ほかで使っていない分も消えます。"]);
  assert.equal(await remove(t, "trash", [other.id]), null);
  assert.deepEqual(trashed(t).toSorted(), ["ほか", "先に消した子"]);
  assert.equal(await remove(t, "purge", [parent.id]), null);
  assert.deepEqual(trashed(t), ["ほか"]);
  assert.deepEqual([parent, child, gone].map((c) => t.store.events.list(c.id).length), [0, 0, 0]);
});

test("確かめのあとで作業が始まったチャットは残して理由を出し、先にゴミ箱に入ったものは入れたと数える", async () => {
  const t = open();
  const [busy, ok, gone] = [t.chat("作業中になる"), t.chat("消える"), t.chat("先に消える")];
  let release = () => {};
  const notice = await remove(t, "trash", [busy.id, ok.id, gone.id], async () => {
    await t.api("DELETE /api/chats/:chatId", { params: { chatId: gone.id } });
    release = t.provider.hold();
    await t.api("POST /api/chats/:chatId/messages", { params: { chatId: busy.id }, body: { text: "続けて" } });
    await until(() => t.runner.isBusy(busy.id));
  });
  assert.deepEqual(notice, { text: "3 件中 2 件をゴミ箱に入れました", details: [{ label: "作業中になる", reason: "作業中なので消せません" }] });
  release();
  await until(() => !t.runner.isBusy(busy.id));
  assert.ok(t.store.chats.get(busy.id));
});

test("作業場所を移す予約: 確かめに出し、取りやめてから消す。確かめのあとで入った予約なら残す", async () => {
  const t = open();
  const [known, late] = [t.chat("予約あり"), t.chat("あとから予約")];
  await reserve(t, known.id, null);
  const note = (await check(t, known.id)).notes[0];
  assert.deepEqual([note?.tone, note?.items], ["warning", ["いまあるチャットの予約では、送る前の文も消えます"]]);
  assert.equal(await remove(t, "purge", [known.id]), null);
  assert.equal(t.store.events.list(known.id).length, 0);
  const kept = await remove(t, "purge", [late.id], () => reserve(t, late.id, null));
  assert.match(kept?.details[0]?.reason ?? "", /予約が入った/);
  assert.ok(t.runner.reservationOf(late.id));
});

test("確かめのあとで会話が進んだ・子チャットが増えたものは残し、予約がなくなっただけなら消す", async () => {
  const t = open();
  const [talked, grown, freed] = [t.chat("進んだ"), t.chat("子が増えた"), t.chat("予約をやめた")];
  await reserve(t, freed.id, null);
  const notice = await remove(t, "purge", [talked.id, grown.id, freed.id], async () => {
    // 始まって終わったものも、見せていない会話なので残す
    t.store.events.add(talked.id, { type: "text", text: "見せていない答え" });
    t.chat("あとからの子", grown.id);
    await t.runner.cancelReservations([freed.id]);
  });
  assert.equal(notice?.text, "3 件中 1 件を消しました");
  assert.deepEqual(Object.fromEntries(notice!.details.map((d) => [d.label, d.reason])), { 進んだ: "確かめのあとで、会話が進んだので残しました", 子が増えた: "確かめのあとで、子チャットが増えたので残しました" });
  assert.deepEqual([talked, grown, freed].map((c) => Boolean(t.store.chats.get(c.id))), [true, true, false]);
});

test("確かめのあとでゴミ箱に入った子チャットは、完全に消すと一緒に消えるので残し、ゴミ箱に入れるなら入れる。自分がゴミ箱に入ったものは、まだ残っていると伝える", async () => {
  const t = open();
  const [purged, binned, moved] = [t.chat("完全に"), t.chat("ゴミ箱へ"), t.chat("先にゴミ箱へ")];
  const [a, b] = [t.chat("子 a", purged.id), t.chat("子 b", binned.id)];
  const trash = (id: number) => t.api("DELETE /api/chats/:chatId", { params: { chatId: id } });
  const notice = await remove(t, "purge", [purged.id, moved.id], async () => void (await Promise.all([trash(a.id), trash(moved.id)])));
  assert.equal(notice?.text, "2 件中 1 件をゴミ箱に入れました（完全には消していません）");
  assert.deepEqual(Object.fromEntries(notice!.details.map((d) => [d.label, d.reason])), {
    完全に: "確かめのあとで、子チャットがゴミ箱に入ったので残しました",
    先にゴミ箱へ: "確かめのあとでゴミ箱に入ったので、ゴミ箱に残っています",
  });
  assert.equal(await remove(t, "trash", [binned.id], () => trash(b.id)), null);
  assert.equal(await remove(t, "purge", [purged.id]), null);
  assert.deepEqual(trashed(t).toSorted(), ["ゴミ箱へ", "先にゴミ箱へ", "子 b"].toSorted());
});

test("予約の作りかけが片付けられずに残ったら、完全に消すと頼んでもゴミ箱で止め、残った場所を出す", async () => {
  const t = open();
  const chat = t.chat("作りかけあり");
  await reserve(t, chat.id, "ワークツリー feat/x に変更が残っています");
  const notice = await remove(t, "purge", [chat.id]);
  assert.match(notice?.details[0]?.reason ?? "", /ワークツリー feat\/x に変更が残っています/);
  assert.deepEqual(trashed(t), ["作りかけあり"]);
  assert.ok(t.store.events.list(chat.id).length > 0);
});

test("予約で送る前だった文の行き先を、予約の種類で書き分ける", () => {
  const fate = (move: Partial<ReservedRow["move"]>, more = false) => draftFate({ move: { from_draft: null, new_chat: false, move_only: false, stage: "waiting", ...move } as ReservedRow["move"] }, more) ?? "";
  const draft = { new_chat: true, from_draft: { titled: false } };
  assert.equal(fate({ move_only: true }), "");
  assert.match(fate({}), /消えます$/);
  assert.match(fate({ new_chat: true }), /始めた画面に戻ります/);
  assert.match(fate(draft), /「新しいチャット」の画面に戻ります/);
  assert.match(fate(draft, true), /ゴミ箱から戻すと入力欄に戻ります/);
});
