import { createRef } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import { EMPTY_QUEUE_STATE } from "@shared/chat/chatLive";
import { makeQueuedMessage } from "@shared/chat/testing";
import { ChatScreenContext, type ChatScreenValue } from "@/features/chat/ui";
import { swapContributions } from "@/foundation/ui/points";
import { writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { resizeTo } from "@/foundation/ui/testing/resizeObserver";
import { QueuedMessages } from "./QueuedMessages";
import { storage } from "./storage";

const screen = { chatId: 9005, projectId: 9005, role: "main", host: {}, root: createRef() } as unknown as ChatScreenValue;
const queue = { ...EMPTY_QUEUE_STATE, messages: [makeQueuedMessage("m1"), makeQueuedMessage("m2")] };

test("送信待ちの一覧: 幅が変わって行が折り返し、高さが上限を超えたら「すべて表示」を出し、収まったら消す", async () => {
  installMemoryStorage();
  onTestFinished(swapContributions([]));
  vi.stubGlobal("fetch", async () => Response.json([]));
  writeSetting(storage.settings.collapsed, false);
  let content = 40;
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => content);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => 40);
  const { host } = await mount(() => (
    <ChatScreenContext.Provider value={screen}>
      <QueuedMessages queue={queue} busy childChats={false} resume={null} />
    </ChatScreenContext.Provider>
  ));
  const list = host.querySelector(".queued-list")!;
  const canExpand = () => host.querySelector('[aria-label="すべて表示"]') !== null;
  expect(canExpand()).toBe(false);
  content = 80;
  await run(() => resizeTo(list, 100, 40));
  expect(canExpand()).toBe(true);
  content = 40;
  await run(() => resizeTo(list, 300, 40));
  expect(canExpand()).toBe(false);
});
