import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { loadKnownChats } from "@/features/chat/ui/testing";
import { defineSurface } from "@/features/panel/ui";
import { useTestPanelStore } from "@/features/panel/ui/testing";
import { detachChild, detachToList, raiseChildren, type DetachRequest } from "./detachChild";

installMemoryStorage();

const ARCHIVED = { archived_at: "2026-12-01T00:00:00Z" };
const child = makeChat(3, { parent_chat_id: 1, ...ARCHIVED });
/** child の下で、先に別にアーカイブしていた孫（child を戻しても戻らない） */
const grandchild = makeChat(7, { parent_chat_id: 3, ...ARCHIVED });
const TO: DetachRequest = { parentId: null, groupId: null, restore: true };

interface Answer {
  answer?: boolean;
  refuse?: RegExp;
}

/** 確かめに answer で答えて run を流す（refuse に合う URL は断る）。run の答えか断られた理由・コアに頼んだ変更・出たダイアログ */
async function outcomeOf<T>(run: () => Promise<T>, { answer = true, refuse }: Answer = {}) {
  // 外したあとの後始末が読む、右の欄のタブ（child は開いていない）
  useTestPanelStore({ surfaces: [defineSurface({ id: "agents", label: "右の欄", accepts: ["subagent", "file"], closeOnEsc: false, whenEmpty: "close" })] });
  const sent: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent.push(`${init.method} ${url} ${String(init.body)}`);
    return refuse?.test(url) ? Response.json({ error: "断る" }, { status: 409 }) : Response.json(makeChat(3));
  });
  const asked = answerConfirm(answer ? false : null);
  const result = await run().catch((e: Error) => e.message);
  return { result, sent, titles: asked.map((a) => a.title), message: (asked[0]?.kind === "confirm" && asked[0].message) || "" };
}

/** child を to へ外す（result は外したチャットの ID か、断られた理由） */
const detach = (to: DetachRequest, answer?: Answer) => outcomeOf(async () => (await detachChild(child, to))?.id ?? null, answer);

const DETACH = 'POST /api/chats/3/detach {"parent_chat_id":null,"group_id":null,"archived":false}';
const RESTORE = 'PATCH /api/chats/7 {"archived":false}';

test("detachChild: 一緒に選んだ、その下のアーカイブ済みのものは、外したあとに戻す（確かめは 1 回で、戻すことも言う）", async () => {
  const { result, sent, titles, message } = await detach({ ...TO, along: [grandchild] });
  assert.deepEqual([result, sent, titles], [3, [DETACH, RESTORE], ["「チャット3」を親チャットから外しますか？"]]);
  assert.ok(message.startsWith("アーカイブから戻し、親のないチャットにして、サイドバーの一覧に並べます。"), message);
  assert.ok(message.endsWith("も一緒についていきます。一緒に選んだアーカイブ済みの 1 件も、アーカイブから戻します。"), message);
});

test("detachChild: 一緒に選んだものがなければ、外すだけで、ほかのものを戻すとは言わない", async () => {
  const { result, sent, message } = await detach(TO);
  assert.deepEqual([result, sent], [3, [DETACH]]);
  assert.ok(message.endsWith("も一緒についていきます。"), message);
});

test("detachChild: やめた・外すのを断られたら、一緒に選んだものも戻さない。戻すのだけ断られたら、外したままで知らせる", async () => {
  const along = { ...TO, along: [grandchild] };
  const cancelled = await detach(along, { answer: false });
  assert.deepEqual([cancelled.result, cancelled.sent], [null, []]);
  const refused = await detach(along, { refuse: /detach/ });
  assert.deepEqual([refused.result, refused.sent], ["断る", [DETACH]]);
  const left = await detach(along, { refuse: /chats\/7/ });
  assert.deepEqual([left.result, left.sent, left.titles[1]], [3, [DETACH, RESTORE], "1 件はアーカイブから戻せませんでした"]);
});

/** 親の違う子チャット（4 はアーカイブ済みで、その下に先に別にアーカイブした孫 8） */
const picked = [makeChat(5, { parent_chat_id: 2 }), makeChat(4, { parent_chat_id: 1, ...ARCHIVED })];
const under = makeChat(8, { parent_chat_id: 4, ...ARCHIVED });
const toList = (note?: string, answer?: Answer) => {
  loadKnownChats([picked[0]], [picked[1], under]);
  return outcomeOf(async () => (await detachToList(picked, [under], note)).map((c) => c.id), answer);
};
const detachOf = (id: number) => `POST /api/chats/${id}/detach {"parent_chat_id":null,"group_id":null,"archived":false}`;

test("detachToList: 2 件以上でも確かめは 1 回で、渡した順に親のないチャットにし、アーカイブ済みは戻す。除いたものも言う", async () => {
  const { result, sent, titles, message } = await toList("作業中の 1 件は移しません");
  assert.deepEqual(titles, ["2 件の子チャットを親から外しますか？"]);
  assert.deepEqual([result, sent], [[5, 4], [detachOf(5), detachOf(4), 'PATCH /api/chats/8 {"archived":false}']]);
  assert.ok(message.startsWith("親のないチャットにして、サイドバーの一覧に並べます。\nいまの親の発言の下のチップは消え、"), message);
  assert.ok(message.endsWith("も一緒についていきます。アーカイブ済みの 2 件はアーカイブから戻します。作業中の 1 件は移しません。"), message);
});

test("detachToList: 一部を断られたら、外せたものだけを返して名前と理由を知らせ、外せなかったものの下は戻さない。やめたら何も送らない", async () => {
  const some = await toList(undefined, { refuse: /chats\/4\/detach/ });
  assert.deepEqual([some.result, some.sent, some.titles[1]], [[5], [detachOf(5), detachOf(4)], "1 件は親から外せませんでした"]);
  const cancelled = await toList(undefined, { answer: false });
  assert.deepEqual([cancelled.result, cancelled.sent, cancelled.titles.length], [[], [], 1]);
});

test("detachToList・raiseChildren: 1 件なら、名前を出す 1 件の確かめ", async () => {
  const list = await outcomeOf(async () => (await detachToList([child], [grandchild])).map((c) => c.id));
  assert.deepEqual([list.result, list.sent, list.titles], [[3], [DETACH, RESTORE], ["「チャット3」を親チャットから外しますか？"]]);
  const raised = await outcomeOf(() => raiseChildren([makeChat(6, { parent_chat_id: 3 })], 9));
  assert.deepEqual([raised.sent, raised.titles], [['POST /api/chats/6/detach {"parent_chat_id":9}'], ["「チャット6」を親チャットから外しますか？"]]);
});
