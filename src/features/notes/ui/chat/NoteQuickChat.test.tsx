import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { Chat } from "@shared/chat/types";
import type { DraftRestrictionsState } from "@/features/chat/ui";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { swapContributions } from "@/foundation/ui/points";
import { heldResponse } from "@/foundation/ui/testing/heldFetch";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { NoteQuickChat } from "./NoteQuickChat";

const PROJECT = 9007;
const RESTRICTIONS: DraftRestrictionsState = { provider: "claude", loaded: true, sandboxEnabled: true, editScopeEnabled: true, disabledReason: null, payload: {}, barFitKey: "", set: () => {}, reset: () => {} };
const WORKING = makeChat(9007, { project_id: PROJECT, note_path: "a.md", status: "running", active_at: "2026-01-01T00:00:01.000Z" });
let cancel: () => Response;

beforeEach(() => {
  installMemoryStorage();
  onTestFinished(swapContributions([]));
  cancel = () => Response.json({});
  // チャットの一覧と停止の頼みだけに答える（ほかの読み込みは待たせたままにする）
  vi.stubGlobal("fetch", (url: string) => {
    if (url.endsWith("/api/chats")) return Promise.resolve(Response.json([WORKING]));
    return url.endsWith("/cancel") ? Promise.resolve(cancel()) : heldResponse();
  });
  // jsdom にはない（入力欄の見張りが呼ぶ）
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

async function open() {
  onTestFinished(() => publishServerEvent({ type: "chat_deleted", id: WORKING.id, project_id: PROJECT }));
  const { host } = await mount(() => (
    <NoteQuickChat projectId={PROJECT} path="a.md" beforeSend={async () => {}} sendWait={null} onOpenChat={() => {}} onHide={() => {}} chipsRef={() => {}} queueRef={() => {}} draftRestrictions={RESTRICTIONS} />
  ));
  const button = () => host.querySelector<HTMLButtonElement>(".send-button.stop");
  const change = (patch: Partial<Chat>) => run(() => publishServerEvent({ type: "chat", chat: { ...WORKING, ...patch } }));
  // 前のテストが一覧を読んでいたら、読み直さずに消したままなので、知らせで入れる
  await change({});
  return { change, stopping: () => button()?.classList.contains("stopping") ?? null, stop: () => run(() => button()!.click()) };
}

test("停止を押したら「停止中」と出し、止まったら外す。止められなかったら戻す", async () => {
  const c = await open();
  expect(c.stopping()).toBe(false);
  await c.stop();
  expect(c.stopping()).toBe(true);
  await c.change({ title: "名前だけ変わった" });
  expect(c.stopping()).toBe(true);
  await c.change({ status: "completed", active_at: "2026-01-01T00:00:02.000Z" });
  await c.change({ status: "running", active_at: "2026-01-01T00:00:03.000Z" });
  expect(c.stopping()).toBe(false);
  cancel = () => Response.json({ error: "だめ" }, { status: 500 });
  await c.stop();
  expect(c.stopping()).toBe(false);
});

test("止まってすぐ送信待ちの次の作業が始まったら（止まった様子を描かなくても）、「停止中」を残さない", async () => {
  const c = await open();
  await c.stop();
  await c.change({ status: "running", active_at: "2026-01-01T00:00:03.000Z" });
  expect(c.stopping()).toBe(false);
});
