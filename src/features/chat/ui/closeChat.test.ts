import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import type { ReservationRefusal } from "@shared/chat/reservation";
import { makeChat } from "@shared/chat/testing";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { closeChatWithChoice } from "./closeChat";
import { loadKnownChats } from "./testing";

installMemoryStorage();

/** ✕ を押して出たダイアログ（何も選ばずに閉じる） */
async function askedOnClose(chat_ids: number[], refusals: ReservationRefusal[] = []) {
  const asked: AskRequest[] = [];
  setAskHost((req) => {
    asked.push(req);
    if (req.kind === "choice") req.resolve(null, false, []);
  });
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ chat_ids, refusals }), { headers: { "content-type": "application/json" } }));
  onTestFinished(() => {
    setAskHost(undefined);
    vi.unstubAllGlobals();
  });
  await loadKnownChats([makeChat(1), makeChat(2, { parent_chat_id: 1 })]);
  await closeChatWithChoice(makeChat(1), () => assert.fail("何も選んでいない"));
  const [req] = asked;
  assert.ok(req?.kind === "choice");
  return { choices: req.choices.map((c) => c.value), message: req.message ?? "" };
}

test("閉じるときの選択肢: 予約があれば取り消すことを添え、いま断られるならアーカイブと削除を出さずに理由を書く", async () => {
  const plain = await askedOnClose([]);
  assert.deepEqual([plain.choices, /予約/.test(plain.message)], [["close", "archive", "delete"], false]);
  const reserved = await askedOnClose([2]);
  assert.deepEqual([reserved.choices, /作業場所を移す予約は取り消します/.test(reserved.message)], [["close", "archive", "delete"], true]);
  const refused = await askedOnClose([2], [{ chat_id: 2, reason: "cancelling" }]);
  assert.deepEqual([refused.choices, /いまはアーカイブも削除もできません.*取りやめています/.test(refused.message)], [["close"], true]);
});
