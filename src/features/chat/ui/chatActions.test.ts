import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { activeChats } from "./store/knownChats";
import { storage } from "./storage";
import { confirmArchiveChats, confirmDeleteChats, markChatsSeen } from "./chatActions";

installMemoryStorage();

// 偽の api（busy の ID は作業中として断る）
const fake = { busy: new Set<number>(), archived: [] as number[], deleted: [] as number[] };

/** ダイアログをすべて「実行」で答え、出た依頼を順に覚える（skip なら「次からは確かめない」をチェックして答える） */
function answerAll({ skip = false }: { skip?: boolean } = {}): AskRequest[] {
  const asked: AskRequest[] = [];
  setAskHost((req) => {
    asked.push(req);
    if (req.kind === "confirm") req.resolve(true, (req.checks ?? []).map(() => skip), "");
  });
  fake.busy.clear();
  fake.archived = [];
  fake.deleted = [];
  const archive = vi.spyOn(chatsApi, "archiveChat").mockImplementation(async (id) => {
    if (fake.busy.has(id)) throw new Error("作業中です");
    fake.archived.push(id);
    return makeChat(id);
  });
  const remove = vi.spyOn(chatsApi, "deleteChat").mockImplementation(async (id) => {
    if (fake.busy.has(id)) throw new Error("作業中です");
    fake.deleted.push(id);
    return { trash_id: String(id) };
  });
  onTestFinished(() => {
    setAskHost(undefined);
    writeSetting(storage.settings.confirmArchive, true);
    writeSetting(storage.settings.confirmRestore, true);
    writeSetting(storage.settings.confirmDelete, true);
    archive.mockRestore();
    remove.mockRestore();
  });
  return asked;
}

test("1 件なら確かめの文に名前が入る（直に渡しても配列でも）", async () => {
  const asked = answerAll();
  const chat = makeChat(1, { title: "調べもの", archived_at: null });
  assert.equal(await confirmArchiveChats(chat), true);
  assert.equal(await confirmArchiveChats([chat]), true);
  assert.equal(await confirmDeleteChats([chat]), true);
  assert.deepEqual(
    asked.map((r) => r.kind === "confirm" && r.title),
    ["チャット「調べもの」をアーカイブしますか？", "チャット「調べもの」をアーカイブしますか？", "チャット「調べもの」を削除しますか？"],
  );
  assert.deepEqual(fake.archived, [1, 1]);
  assert.deepEqual(fake.deleted, [1]);
  // 30 日で消えることと、残し方を書く
  const messages = asked.map((r) => (r.kind === "confirm" ? (r.message ?? "") : ""));
  assert.match(messages[0] ?? "", /30 日たつと、ゴミ箱に入ります.*アーカイブせずに固定してください/s);
  assert.match(messages[2] ?? "", /削除せずに固定してください/);
});

test("まとめては 1 件ずつ送り、断られたものを最後に 1 回だけ知らせる", async () => {
  const asked = answerAll();
  const chats = [1, 2, 3].map((id) => makeChat(id, { title: `チャット${id}`, archived_at: null }));
  fake.busy.add(1).add(3);
  assert.equal(await confirmArchiveChats(chats), true);
  assert.deepEqual(fake.archived, [2]);
  assert.equal(asked.length, 2);
  const [ask, told] = asked;
  assert.ok(ask.kind === "confirm" && ask.title === "3 件のチャットをアーカイブしますか？");
  assert.ok(told.kind === "confirm" && told.hideCancel);
  assert.equal(told.title, "2 件はアーカイブできませんでした");
  assert.equal(told.message, "「チャット1」: 作業中です\n「チャット3」: 作業中です");
});

test("まとめては、1 件もできなかったら false（やめたときと同じ。選んだまま残せるように）", async () => {
  const asked = answerAll();
  const chats = [1, 2].map((id) => makeChat(id, { title: `チャット${id}`, archived_at: null }));
  fake.busy.add(1).add(2);
  assert.equal(await confirmArchiveChats(chats), false);
  assert.equal(await confirmDeleteChats(chats), false);
  assert.deepEqual(asked.filter((r) => r.kind === "confirm" && r.hideCancel).map((r) => r.title), ["2 件はアーカイブできませんでした", "2 件は削除できませんでした"]);
});

test("まとめて既読は、全部断られたら false（既読にするものがもうなければ、送らずに true）", async () => {
  const asked = answerAll();
  const seen = vi.spyOn(chatsApi, "markSeen").mockRejectedValue(new Error("通信できません"));
  onTestFinished(() => seen.mockRestore());
  const unread = [makeChat(1, { unread: true }), makeChat(2, { unread: true }), makeChat(3)];
  assert.equal(await markChatsSeen(unread), false);
  assert.deepEqual(asked.map((r) => r.title), ["2 件は既読にできませんでした"]);
  assert.equal(await markChatsSeen([makeChat(3)]), true);
  seen.mockResolvedValueOnce(makeChat(1));
  assert.equal(await markChatsSeen(unread), true);
});

test("1 件を直に渡したときは、断りを知らせずに投げる（呼ぶ側が知らせる）", async () => {
  const asked = answerAll();
  fake.busy.add(1);
  await assert.rejects(confirmArchiveChats(makeChat(1, { archived_at: null })), /作業中です/);
  assert.equal(asked.length, 1);
});

test("「次からは確かめない」をチェックしたら、次からは聞かずにアーカイブ・削除する", async () => {
  const asked = answerAll({ skip: true });
  const chat = makeChat(1, { title: "調べもの", archived_at: null });
  assert.equal(await confirmArchiveChats(chat), true);
  assert.equal(await confirmDeleteChats([chat]), true);
  assert.equal(asked.length, 2);
  assert.ok(asked.every((r) => r.kind === "confirm" && r.checks?.length === 1));
  assert.equal(readSetting(storage.settings.confirmArchive), false);
  assert.equal(readSetting(storage.settings.confirmDelete), false);
  assert.equal(await confirmArchiveChats([chat, makeChat(2, { archived_at: null })]), true);
  assert.equal(await confirmDeleteChats([chat]), true);
  assert.equal(asked.length, 2);
  assert.deepEqual(fake.archived, [1, 1, 2]);
  assert.deepEqual(fake.deleted, [1, 1]);
});

test("アーカイブから戻すときも「次からは確かめない」を添え、チェックしたら次からは聞かずに戻す（アーカイブの確かめとは別）", async () => {
  const asked = answerAll({ skip: true });
  const archived = makeChat(1, { archived_at: "2026-12-01T00:00:00Z" });
  assert.equal(await confirmArchiveChats(archived), true);
  assert.equal(asked.length, 1);
  const [ask] = asked;
  assert.ok(ask.kind === "confirm" && ask.confirmLabel === "戻す" && ask.checks?.length === 1);
  assert.equal(readSetting(storage.settings.confirmRestore), false);
  assert.equal(readSetting(storage.settings.confirmArchive), true);
  assert.equal(await confirmArchiveChats([archived, makeChat(2, { archived_at: "2026-12-01T00:00:00Z" })]), true);
  assert.equal(asked.length, 1);
  // アーカイブはまだ確かめる
  assert.equal(await confirmArchiveChats(makeChat(3, { archived_at: null })), true);
  assert.equal(asked.length, 2);
  assert.deepEqual(fake.archived, [1, 1, 2, 3]);
});

test("アーカイブの確かめを切っても、戻すときは確かめる", async () => {
  const asked = answerAll();
  writeSetting(storage.settings.confirmArchive, false);
  assert.equal(await confirmArchiveChats(makeChat(1, { archived_at: "2026-12-01T00:00:00Z" })), true);
  assert.equal(asked.length, 1);
  const [ask] = asked;
  assert.ok(ask.kind === "confirm" && ask.confirmLabel === "戻す");
});

test("チェックせずに実行したら、次も確かめる", async () => {
  const asked = answerAll();
  const chat = makeChat(1, { archived_at: null });
  await confirmArchiveChats(chat);
  await confirmArchiveChats(chat);
  assert.equal(asked.length, 2);
  assert.equal(readSetting(storage.settings.confirmArchive), true);
});

test("固定したものを含むアーカイブ・削除は、「次からは確かめない」にしていても確かめ、固定が外れることを伝える", async () => {
  const asked = answerAll();
  writeSetting(storage.settings.confirmArchive, false);
  writeSetting(storage.settings.confirmDelete, false);
  const pinned = makeChat(11, { title: "残すつもり", pinned: true, archived_at: null });
  const parent = makeChat(12, { title: "親", archived_at: null });
  const old = makeChat(20, { title: "祖父母", archived_at: null });
  const active = [pinned, parent, makeChat(13, { parent_chat_id: 12, pinned: true, archived_at: null }), old, makeChat(22, { parent_chat_id: 21, pinned: true, archived_at: null })];
  const archived = [makeChat(21, { parent_chat_id: 20, archived_at: "2026-12-01T00:00:00Z" })];
  const all = vi.spyOn(chatsApi, "allChats").mockImplementation(async (query) => (query?.archived ? archived : active));
  onTestFinished(() => all.mockRestore());
  await activeChats.reload();
  const messages = () => asked.map((r) => (r.kind === "confirm" ? String(r.message) : ""));

  assert.equal(await confirmArchiveChats(pinned), true);
  assert.match(messages()[0], /固定も外れます。/);
  assert.equal(await confirmDeleteChats([pinned, parent]), true);
  assert.match(messages()[1], /固定したチャット 2 件も含みます（固定は外れます）。/);
  // 親は固定していなくても、一緒に片付ける子が固定なら確かめる
  assert.equal(await confirmArchiveChats(parent), true);
  assert.match(messages()[2], /固定したチャット 1 件も含みます（固定は外れます）。/);
  // 固定がなければ、これまでどおり聞かない
  assert.equal(await confirmArchiveChats(makeChat(14, { archived_at: null })), true);
  assert.equal(asked.length, 3);
  // アーカイブした子の下の、一覧に戻して固定した孫も、一緒に片付くので数える
  assert.equal(await confirmDeleteChats(old), true);
  assert.match(messages()[3], /子チャット 2 件（孫も）も一緒に削除します。.*固定したチャット 1 件も含みます（固定は外れます）。/s);
  assert.equal(await confirmArchiveChats(old), true);
  assert.match(messages()[4], /固定したチャット 1 件も含みます（固定は外れます）。.*子チャット 1 件（孫も）も一緒にアーカイブします。/s);
});
