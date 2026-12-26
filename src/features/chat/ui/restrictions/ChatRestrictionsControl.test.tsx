import { expect, onTestFinished, test, vi } from "vitest";
import type { Chat } from "@shared/chat/types";
import { makeChat } from "@shared/chat/testing";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";
import { mount, run } from "@/foundation/ui/testing/render";
import { ChatRestrictionsControl, useChatRestrictionsControl } from "./ChatRestrictionsControl";

// 制限のボタンを描く。確かめは止めておき、テストが答える
async function setup() {
  // jsdom は popover を持たず、大きさも計算しない（見えているかだけを、隠した枠の中かで決める）
  const shown = function (this: Element) {
    return this.closest('[style*="display: none"]') === null;
  };
  const missing = { showPopover: () => {}, hidePopover: () => {}, checkVisibility: shown };
  for (const [name, value] of Object.entries(missing)) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value });
    onTestFinished(() => void Reflect.deleteProperty(HTMLElement.prototype, name));
  }
  const rects = vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
    return (shown.call(this) ? [new DOMRect()] : []) as unknown as DOMRectList;
  });
  onTestFinished(() => rects.mockRestore());
  const asked: AskRequest[] = [];
  setAskHost((req) => asked.push(req));
  onTestFinished(() => setAskHost(undefined));
  const fetched = vi.fn(async (_url: string) => Response.json(makeChat(1)));
  vi.stubGlobal("fetch", fetched);
  function Part({ chat, busy }: { chat: Chat; busy: boolean }) {
    const control = useChatRestrictionsControl({ chat, common: false, busy, permissionMode: "default" });
    return control && <ChatRestrictionsControl {...control.controlProps} />;
  }
  const chat = makeChat(1);
  let busy = false;
  const m = await mount(() => <Part chat={chat} busy={busy} />);
  const button = () => m.host.querySelector<HTMLButtonElement>(".chat-restrictions-button")!;
  const checks = () => [...document.querySelectorAll<HTMLInputElement>(".chat-restrictions-popover input")];
  const open = () => run(() => button().click());
  const answer = (ok: boolean) => run(() => asked[0].kind === "confirm" && asked[0].resolve(ok, [], ""));
  return { m, open, checks, answer, asked, saves: () => fetched.mock.calls.filter(([url]) => String(url).includes("restrictions")).length, setBusy: (next: boolean) => ((busy = next), m.draw()) };
}

test("オフにする確かめに答えたら保存する", async () => {
  const t = await setup();
  await t.open();
  await run(() => t.checks()[0].click());
  expect(t.checks().map((c) => c.disabled)).toEqual([true, true]);
  await t.answer(true);
  expect({ saves: t.saves(), disabled: t.checks().map((c) => c.disabled) }).toEqual({ saves: 1, disabled: [false, false] });
});

test("確かめを出したままタブが裏に回り、裏にいる間に答えても、保存せず、戻したあとも押せる", async () => {
  const t = await setup();
  await t.open();
  await run(() => t.checks()[0].click());
  await t.m.toBack();
  await t.answer(true);
  await t.m.toFront();
  if (t.checks().length === 0) await t.open();
  expect({ saves: t.saves(), disabled: t.checks().map((c) => c.disabled) }).toEqual({ saves: 0, disabled: [false, false] });
});

test("開いている間に変えられなくなったら閉じ、変えられるように戻っても勝手に開かない", async () => {
  const t = await setup();
  await t.open();
  expect(t.checks().length).toBe(2);
  await t.setBusy(true);
  expect(t.checks().length).toBe(0);
  await t.setBusy(false);
  expect(t.checks().length).toBe(0);
});
