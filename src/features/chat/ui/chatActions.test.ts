import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { onTestFinished, test, vi } from "vitest";
import type { Chat } from "@shared/chat/types";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";
import { ToastHost } from "@/foundation/ui/kit/toast";
import { openTargets, type OpenTargetHandler } from "@/foundation/ui/navigation/open";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";
import { loadKnownChats } from "./testing";
import { confirmArchiveChats, confirmDeleteChats, confirmMoveChatToProject, markChatsSeen } from "./chatActions";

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

test("作業場所を移す予約があれば、確かめを切っていても聞き、予約を取り消すことを添えて頼む。しまう確かめで聞いていなければ、取り消しを頼まない", async () => {
  const asked = answerAll();
  const reservedIn = (ids: number[], preparing: number[] = []) =>
    vi.stubGlobal("fetch", async (url: string) => {
      if (!String(url).includes("/api/reservations")) throw new Error("つながりません");
      return new Response(JSON.stringify({ chat_ids: ids, refusals: preparing.map((chat_id) => ({ chat_id, reason: "preparing" })) }), { headers: { "content-type": "application/json" } });
    });
  onTestFinished(() => void vi.unstubAllGlobals());
  writeSetting(storage.settings.confirmArchive, false);
  const [chat, other] = [makeChat(1, { title: "相談" }), makeChat(2)];
  reservedIn([9]);
  await confirmArchiveChats(chat);
  assert.deepEqual([asked.length, vi.mocked(chatsApi.archiveChat).mock.lastCall?.[3]], [0, { cancelReservations: false }]);
  reservedIn([1]);
  await confirmArchiveChats([chat, other]);
  await confirmArchiveChats(chat);
  await confirmDeleteChats(chat);
  assert.deepEqual(asked.map((r) => r.title), ["予約を取り消して、2 件のチャットをアーカイブしますか？", "予約を取り消して、チャット「相談」をアーカイブしますか？", "チャット「相談」を削除しますか？"]);
  for (const r of asked) assert.match((r.kind === "confirm" && r.message) || "", /作業場所を移す予約は取り消します（タスクを頼んでいたら、頼む前の状態に戻ります）/);
  assert.deepEqual([vi.mocked(chatsApi.archiveChat).mock.lastCall?.[3], vi.mocked(chatsApi.deleteChat).mock.lastCall?.[1]], [{ cancelReservations: true }, { cancelReservations: true }]);
  // 用意の途中なら、取り消すと聞かずに理由を知らせる
  reservedIn([1], [1]);
  const calls = [vi.mocked(chatsApi.archiveChat).mock.calls.length, vi.mocked(chatsApi.deleteChat).mock.calls.length];
  assert.deepEqual([await confirmArchiveChats(chat), await confirmDeleteChats(chat)], [false, false]);
  assert.deepEqual([vi.mocked(chatsApi.archiveChat).mock.calls.length, vi.mocked(chatsApi.deleteChat).mock.calls.length], calls);
  assert.deepEqual(asked.slice(-2).map((r) => r.title), ["アーカイブできませんでした", "削除できませんでした"]);
  assert.match((asked.at(-1)?.kind === "confirm" && asked.at(-1)?.message) || "", /用意が済むのを待つか/);
});

test("別のプロジェクトへ移す確かめにも、作業場所を移す予約を取り消すことを添える（予約がなければ書かない）", async () => {
  const asked = answerConfirm(null);
  for (const chat_ids of [[1], []]) {
    vi.stubGlobal("fetch", async (url: string) => new Response(JSON.stringify(String(url).includes("/api/reservations") ? { chat_ids, refusals: [] } : []), { headers: { "content-type": "application/json" } }));
    await confirmMoveChatToProject(makeChat(1), { id: 2, name: "移す先", kind: null });
  }
  onTestFinished(() => void vi.unstubAllGlobals());
  assert.deepEqual(asked.map((r) => r.kind === "confirm" && /作業場所を移す予約は取り消します/.test(r.message ?? "")), [true, false]);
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

test("まとめて戻すのを断られたら、アーカイブから戻せなかったと知らせる", async () => {
  const asked = answerAll();
  fake.busy.add(1);
  assert.equal(await confirmArchiveChats([1, 2].map((id) => makeChat(id, { archived_at: "2026-12-01T00:00:00Z" }))), true);
  assert.equal(asked[1]?.title, "1 件はアーカイブから戻せませんでした");
});

/** いま出ている知らせ（HTML。文とボタンを読む） */
const toasts = () => renderToStaticMarkup(createElement(ToastHost));

test("1 件を削除したら、直に渡しても・選んだ 1 件でも、名前と「元に戻す」の知らせを出す（断られたら出さない）", async () => {
  answerAll();
  assert.equal(await confirmDeleteChats(makeChat(31, { title: "直に渡した" })), true);
  assert.match(toasts(), /「直に渡した」をゴミ箱に入れました.*元に戻す/s);
  assert.equal(await confirmDeleteChats([makeChat(32, { title: "選んだ 1 件" })]), true);
  assert.match(toasts(), /「選んだ 1 件」をゴミ箱に入れました.*元に戻す/s);
  fake.busy.add(33);
  assert.equal(await confirmDeleteChats([makeChat(33, { title: "断られた" })]), false);
  assert.ok(!toasts().includes("断られた"), toasts());
});

test("まとめて削除は、ゴミ箱に入れられた件数だけを知らせる（1 件も入れられなければ出さない）", async () => {
  answerAll();
  fake.busy.add(1).add(2).add(3);
  const chats = [1, 2, 3, 4, 5].map((id) => makeChat(id));
  assert.equal(await confirmDeleteChats(chats.slice(0, 3)), false);
  assert.ok(!/[03] 件のチャットをゴミ箱に入れました/.test(toasts()), toasts());
  assert.equal(await confirmDeleteChats(chats), true);
  assert.ok(toasts().includes("2 件のチャットをゴミ箱に入れました"), toasts());
});

/** チャット 1 を見ているときに、1 と 2 をプロジェクト 2 のグループ G4 へ移す（refuse は断るチャット）。順に送った要求と、開き直したチャットを返す */
async function moveTwo(refuse: readonly number[]) {
  const asked = answerAll();
  const log: string[] = [];
  const opened: string[] = [];
  vi.spyOn(chatsApi, "moveChat").mockImplementation(async (id, projectId, { groupId } = {}) => {
    log.push(`${id} を ${projectId} の G${groupId} へ`);
    if (refuse.includes(id)) throw new Error("断る");
    return makeChat(id, { project_id: projectId });
  });
  vi.stubGlobal("window", { location: { hash: "#/projects/1/chats/1" } });
  const handler: OpenTargetHandler<"chat"> = { kind: "chat", open: ({ projectId, chatId }) => opened.push(`${projectId} の ${chatId}`) > 0 };
  useTestContributions([openTargets.item(handler)]);
  const moved = await confirmMoveChatToProject([makeChat(1), makeChat(2)], { id: 2, name: "移す先", kind: null }, { group: { id: 4, name: "G4" } });
  return { moved: moved.map((c) => `${c.project_id} の ${c.id}`), log, opened, told: asked.slice(1).map((r) => r.title) };
}

test("別のプロジェクトへ移したら、見ているチャットを移した先で開き直す（移せなかったら、移す先では開かない）", async () => {
  const log = ["1 を 2 の G4 へ", "2 を 2 の G4 へ"];
  // 移したものは、移したあとの形で返す
  assert.deepEqual(await moveTwo([]), { moved: ["2 の 1", "2 の 2"], log, opened: ["2 の 1"], told: [] });
  assert.deepEqual(await moveTwo([1]), { moved: ["2 の 2"], log, opened: [], told: ["1 件は移動できませんでした"] });
  assert.deepEqual(await moveTwo([1, 2]), { moved: [], log, opened: [], told: ["2 件は移動できませんでした"] });
});

test("別のプロジェクトへ移す確かめは、アーカイブ済みの子チャットと、その下の子も見て、一緒に移る数と外れるものを言う", async () => {
  const asked = answerConfirm(null);
  const old = { archived_at: "2026-12-01T00:00:00Z" };
  const parent = makeChat(1, { group_id: 3, task: makeChatTask(7) });
  await loadKnownChats([parent, makeChat(2, { parent_chat_id: 1 }), makeChat(4, { parent_chat_id: 3, worktree_path: "/wt/a" }), makeChat(5)], [makeChat(3, { ...old, parent_chat_id: 1 })]);
  const project = { id: 2, name: "移す先", kind: null };
  assert.deepEqual(await confirmMoveChatToProject(parent, project), []);
  assert.deepEqual(await confirmMoveChatToProject([parent, makeChat(5)], project, { group: { id: 4, name: "G4" } }), []);
  const children = "子チャット 3 件（孫も）も一緒に移し、その作業場所（ワークツリー）は外れます。";
  assert.deepEqual(
    asked.map((r) => (r.kind === "confirm" ? r.message?.replace(/^.*会話はそのまま続けられます。/, "") : r.kind)),
    [`いまのグループ・タスクとのつながりは外れます。${children}`, `いまのタスクとのつながりは外れ、グループ「G4」に入れます。${children}`],
  );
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

test("1 件を断られたら、理由をここで知らせて false（投げないので、呼ぶ側が受け忘れても、何も出ないまま終わらない）", async () => {
  const asked = answerAll();
  fake.busy.add(1);
  assert.equal(await confirmArchiveChats(makeChat(1, { archived_at: null })), false);
  assert.equal(await confirmArchiveChats([makeChat(1, { archived_at: "2026-12-01T00:00:00Z" })]), false);
  assert.equal(await confirmDeleteChats(makeChat(1)), false);
  assert.deepEqual(
    asked.flatMap((r) => (r.kind === "confirm" && r.hideCancel ? [[r.title, r.message]] : [])),
    [["アーカイブできませんでした", "作業中です"], ["アーカイブから戻せませんでした", "作業中です"], ["削除できませんでした", "作業中です"]],
  );
});

test("アーカイブ・削除は、先祖も渡した子チャットを送らない（別にアーカイブすると、親を戻しても戻らない）。確かめの文も、送るものの数と名前", async () => {
  const asked = answerAll();
  const [parent, child, other] = [makeChat(1, { title: "親" }), makeChat(2, { parent_chat_id: 1 }), makeChat(3)];
  await loadKnownChats([parent, child, other]);
  assert.equal(await confirmArchiveChats([parent, child, other]), true);
  assert.equal(await confirmArchiveChats([child, parent]), true);
  assert.equal(await confirmDeleteChats([child, parent]), true);
  assert.deepEqual([fake.archived, fake.deleted], [[1, 3, 1], [1]]);
  assert.deepEqual(asked.map((r) => r.title), ["2 件のチャットをアーカイブしますか？", "チャット「親」をアーカイブしますか？", "チャット「親」を削除しますか？"]);
});

test("戻すのは渡したものすべて（子だけを先にアーカイブしていたものは、親を戻しても戻らない）。アーカイブ済みの親と、まだの子なら、子をアーカイブする", async () => {
  const asked = answerAll();
  const old = { archived_at: "2026-12-01T00:00:00Z" };
  const [parent, child, open] = [makeChat(1, old), makeChat(2, { ...old, parent_chat_id: 1 }), makeChat(3, { title: "まだの子", parent_chat_id: 1 })];
  await loadKnownChats([open], [parent, child]);
  assert.equal(await confirmArchiveChats([parent, child]), true);
  assert.deepEqual(fake.archived, [1, 2]);
  assert.equal(await confirmArchiveChats([parent, open]), true);
  assert.deepEqual(fake.archived, [1, 2, 3]);
  assert.deepEqual(asked.map((r) => r.title), ["2 件のチャットをアーカイブから戻しますか？", "チャット「まだの子」をアーカイブしますか？"]);
});

test("まとめての操作が済んだら、済んだものを onSettled に渡す（もうその形のものも。断られたものと、それについていく子は渡さず、1 件もできなければ呼ばない）", async () => {
  answerAll();
  const [parent, child, other, old] = [makeChat(1, { unread: true }), makeChat(2, { parent_chat_id: 1 }), makeChat(3, { unread: true }), makeChat(4, { archived_at: "2026-12-01T00:00:00Z" })];
  await loadKnownChats([parent, child, other], [old]);
  const seen = vi.spyOn(chatsApi, "markSeen").mockImplementation((id) => (fake.busy.has(id) ? Promise.reject(new Error("通信できません")) : Promise.resolve(makeChat(id))));
  onTestFinished(() => seen.mockRestore());
  /** 4 件をまとめて操作して、onSettled に渡ったもの（アーカイブ・削除・既読の順。呼ばれなければ null） */
  const settled = async () => {
    const got: (number[] | null)[] = [];
    for (const run of [confirmArchiveChats<Chat>, confirmDeleteChats<Chat>, markChatsSeen]) {
      const at = got.push(null) - 1;
      await run([parent, child, other, old], { onSettled: (done) => (got[at] = done.map((c) => c.id)) });
    }
    return got;
  };
  assert.deepEqual(await settled(), [[1, 2, 3, 4], [1, 2, 3, 4], [1, 2, 3, 4]]);
  // 既読は、親と子を別々に変える（子は未読ではないので、済んでいる）
  fake.busy.add(1);
  assert.deepEqual(await settled(), [[3, 4], [3, 4], [2, 3, 4]]);
  fake.busy.add(3).add(4);
  assert.deepEqual(await settled(), [null, null, null]);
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
  await loadKnownChats(
    [pinned, parent, makeChat(13, { parent_chat_id: 12, pinned: true, archived_at: null }), old, makeChat(22, { parent_chat_id: 21, pinned: true, archived_at: null })],
    [makeChat(21, { parent_chat_id: 20, archived_at: "2026-12-01T00:00:00Z" })],
  );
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

test("always なら、アーカイブの確かめを切っていても、「次からは確かめない」を添えずに聞く", async () => {
  const asked = answerAll();
  writeSetting(storage.settings.confirmArchive, false);
  const chats = [makeChat(1), makeChat(2)];
  assert.equal(await confirmArchiveChats(chats), true);
  assert.equal(asked.length, 0);
  assert.equal(await confirmArchiveChats(chats, { always: true }), true);
  assert.deepEqual(asked.map((r) => [r.title, r.kind === "confirm" && r.checks]), [["2 件のチャットをアーカイブしますか？", undefined]]);
});
