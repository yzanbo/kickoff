import { expect, onTestFinished, test, vi } from "vitest";
import { makeWorktreePrNotice } from "@shared/git/testing";
import type { WorktreePrNotice } from "@shared/git/types";
import { openPrNotice, worktreePrsStore } from "@/features/worktrees/ui";
import { swapContributions } from "@/foundation/ui/points";
import { heldResponse } from "@/foundation/ui/testing/heldFetch";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { PrNoticeHost, PrNoticeRequestHost } from "./PrNoticeHost";

installMemoryStorage();

async function open(notices: WorktreePrNotice[], Host = PrNoticeHost) {
  onTestFinished(swapContributions([]));
  vi.stubGlobal("fetch", heldResponse);
  worktreePrsStore.set(notices);
  onTestFinished(() => worktreePrsStore.set([]));
  const m = await mount(() => <Host />, { strict: true });
  const dialog = () => m.host.querySelector("dialog");
  return {
    shown: () => [...m.host.querySelectorAll("dialog")].map((d) => /PR (\d+)/.exec(d.querySelector(".pr-notice-link-title")?.textContent ?? "")?.[1]),
    close: () => run(() => dialog()!.close()),
    set: (next: WorktreePrNotice[]) => run(() => worktreePrsStore.set(next)),
    ask: (notice: WorktreePrNotice) => run(() => openPrNotice(notice)),
  };
}

const notice = makeWorktreePrNotice;

test("メインウィンドウ: まだ閉じていない知らせを 1 つずつひとりでに開き、閉じたものは開き直さない", async () => {
  const t = await open([notice(1, { dismissed: true }), notice(2), notice(3)]);
  expect(t.shown()).toEqual(["2"]);
  // 一覧が届き直しても、開いているものを替えない
  await t.set([notice(3), notice(2), notice(4)]);
  expect(t.shown()).toEqual(["2"]);
  await t.close();
  expect(t.shown()).toEqual(["3"]);
  await t.close();
  expect(t.shown()).toEqual(["4"]);
  await t.close();
  expect(t.shown()).toEqual([]);
  await t.set([notice(2), notice(3), notice(4)]);
  expect(t.shown()).toEqual([]);
  await t.set([notice(2), notice(5)]);
  expect(t.shown()).toEqual(["5"]);
});

test("印から頼むと、閉じた知らせも、同じ知らせも何度でも開き、開いている知らせと替わる", async () => {
  const t = await open([notice(1), notice(2, { dismissed: true })]);
  expect(t.shown()).toEqual(["1"]);
  await t.ask(notice(2));
  expect(t.shown()).toEqual(["2"]);
  await t.close();
  expect(t.shown()).toEqual([]);
  await t.ask(notice(2));
  expect(t.shown()).toEqual(["2"]);
  await t.close();
  await t.ask(notice(2));
  expect(t.shown()).toEqual(["2"]);
});

test("もうない・片付け中の知らせを頼まれても開かず、あとで知らせが戻っても開かない", async () => {
  const t = await open([notice(1, { cleaning: true, dismissed: true })], PrNoticeRequestHost);
  await t.ask(notice(1));
  await t.ask(notice(9));
  expect(t.shown()).toEqual([]);
  await t.set([notice(1), notice(9)]);
  expect(t.shown()).toEqual([]);
  // 別ウィンドウは、頼まれたときだけ開く
  await t.ask(notice(9));
  expect(t.shown()).toEqual(["9"]);
});
