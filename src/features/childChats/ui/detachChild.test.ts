import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { defineSurface } from "@/features/panel/ui";
import { useTestPanelStore } from "@/features/panel/ui/testing";
import { detachChild, type DetachRequest } from "./detachChild";

installMemoryStorage();

const ARCHIVED = { archived_at: "2026-12-01T00:00:00Z" };
const child = makeChat(3, { parent_chat_id: 1, ...ARCHIVED });
/** child の下で、先に別にアーカイブしていた孫（child を戻しても戻らない） */
const grandchild = makeChat(7, { parent_chat_id: 3, ...ARCHIVED });
const TO: DetachRequest = { parentId: null, groupId: null, restore: true };

/** 確かめに answer で答えて外す（refuse に合う URL は断る）。外したチャットの ID か断られた理由・コアに頼んだ変更・出たダイアログ */
async function detach(to: DetachRequest, { answer = true, refuse }: { answer?: boolean; refuse?: RegExp } = {}) {
  // 外したあとの後始末が読む、右の欄のタブ（child は開いていない）
  useTestPanelStore({ surfaces: [defineSurface({ id: "agents", label: "右の欄", accepts: ["subagent", "file"], closeOnEsc: false, whenEmpty: "close" })] });
  const sent: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent.push(`${init.method} ${url} ${String(init.body)}`);
    return refuse?.test(url) ? Response.json({ error: "断る" }, { status: 409 }) : Response.json(makeChat(3));
  });
  const asked = answerConfirm(answer ? false : null);
  const result = await detachChild(child, to).then(
    (chat) => chat?.id ?? null,
    (e: Error) => e.message,
  );
  return { result, sent, titles: asked.map((a) => a.title), message: (asked[0]?.kind === "confirm" && asked[0].message) || "" };
}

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
