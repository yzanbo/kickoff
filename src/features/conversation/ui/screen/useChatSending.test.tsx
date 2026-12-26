import { expect, onTestFinished, test, vi } from "vitest";
import { makeChat, makeChatLive } from "@shared/chat/testing";
import type { Chat } from "@shared/chat/types";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { swapContributions } from "@/foundation/ui/points";
import { mount, run } from "@/foundation/ui/testing/render";
import { useChatDetail, useOpenChat } from "@/features/chat/ui";
import { loadActiveChats, startChatStore } from "@/features/chat/ui/testing";
import { useChatSending } from "./useChatSending";

// 作業中のチャットの会話の欄。中断を押し、チャットの変化（status・最後に動いた時刻）を届ける
async function open(id: number) {
  onTestFinished(swapContributions([]));
  vi.stubGlobal("requestIdleCallback", (fn: () => void) => setTimeout(fn, 0));
  vi.stubGlobal("cancelIdleCallback", (timer: number) => clearTimeout(timer));
  const running = makeChat(id, { status: "running", active_at: "2026-12-24T00:00:01.000Z" });
  const detail = { chat: running, events: [], has_earlier: false, after_missing: false, approvals: [], live: makeChatLive(), streaming_text: null, streaming_length: 0 };
  vi.stubGlobal("fetch", async (url: string) => Response.json(new RegExp(`/api/chats/${id}(\\?|$)`).test(url) ? detail : []));
  await loadActiveChats([running]);
  onTestFinished(startChatStore());
  let sending!: ReturnType<typeof useChatSending>;
  function Column({ tell }: { tell: (s: ReturnType<typeof useChatSending>) => void }) {
    tell(useChatSending(useChatDetail(id).chat ?? running, { follow() {} } as never));
    return null;
  }
  // 会話の欄（裏で止まる）の外の殻が、店にチャットを読ませ続ける
  let ready = false;
  function Shell({ tell }: { tell: (ready: boolean) => void }) {
    tell(useOpenChat(id, true).ready);
    return null;
  }
  await mount(() => <Shell tell={(v) => (ready = v)} />);
  await vi.waitFor(() => expect(ready).toBe(true));
  const column = await mount(() => <Column tell={(s) => (sending = s)} />);
  const arrive = (patch: Partial<Chat>) => run(async () => {
      publishServerEvent({ type: "chat", chat: { ...running, ...patch } });
      // 店は 1 フレームに 1 回だけ見せる値を差し替える
      await new Promise(requestAnimationFrame);
    });
  const press = async () => {
    await run(() => sending.send.stop());
    await vi.waitFor(() => expect(sending.live.stopping).toBe(true));
  };
  return { column, arrive, press, stopping: () => sending.live.stopping };
}

test("中断を押したら、止まるまで停止中と出す（名前などが変わっても）", async () => {
  const t = await open(9501);
  expect(t.stopping()).toBe(false);
  await t.press();
  await t.arrive({ title: "新しい名前" });
  expect(t.stopping()).toBe(true);
  await t.arrive({ status: "completed", active_at: "2026-12-24T00:00:05.000Z" });
  await vi.waitFor(() => expect(t.stopping()).toBe(false));
});

test.each([
  ["送信待ちがあり、止めたあと続けて次の作業が始まった", 9502, false, false],
  ["裏にいる間に止まり、次の作業が始まった", 9503, true, true],
])("次の作業には停止中と出さない: %s", async (_name, id, back, ends) => {
  const t = await open(id);
  await t.press();
  if (back) await t.column.toBack();
  if (ends) await t.arrive({ status: "completed", active_at: "2026-12-24T00:00:05.000Z" });
  await t.arrive({ status: "running", active_at: "2026-12-24T00:00:05.010Z" });
  if (back) await t.column.toFront();
  await vi.waitFor(() => expect(t.stopping()).toBe(false));
});
