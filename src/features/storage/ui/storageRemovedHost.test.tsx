import { expect, onTestFinished, test, vi } from "vitest";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { ToastHost } from "@/foundation/ui/kit/toast";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { storageRemovedHost } from "./storageRemovedHost";

installMemoryStorage();

function Host() {
  storageRemovedHost.useEffect?.();
  return <ToastHost />;
}

// 知らせは、出してからしばらく残る（前のテストの分も）ので、文ごとに見る
const actionOf = (host: HTMLElement, text: string) => [...host.querySelectorAll("button")].filter((b) => b.parentElement?.textContent?.includes(text)).map((b) => b.textContent);
const LEFT = "残ったものを見る";

/** 覚えている知らせを、1 回だけ渡すコア */
function notices() {
  const core: { text: string | null; asked: number } = { text: null, asked: 0 };
  vi.stubGlobal("fetch", async () => {
    core.asked++;
    const { text } = core;
    core.text = null;
    return Response.json({ text });
  });
  return core;
}
const removed = (text: string, clean: boolean) => run(() => publishServerEvent({ type: "storage_removed", text, clean }));

test("消し終えたら知らせる。残ったものがあるときだけ、見に行く操作を付ける。前の残りがなければ、起動したときは何も出さない", async () => {
  const core = notices();
  const m = await mount(() => <Host />);
  expect(m.host.textContent).toBe("");
  await removed("全部を消しました", true);
  expect(m.host.textContent).toContain("全部を消しました");
  expect(actionOf(m.host, "全部を消しました")).not.toContain(LEFT);
  core.text = "一部を消しました";
  await removed("一部を消しました", false);
  await vi.waitFor(() => expect(actionOf(m.host, "一部を消しました")).toContain(LEFT));
});

test("前の起動で消し切れなかったものを、起動したときに知らせる", async () => {
  notices().text = "2 件が残っています";
  const m = await mount(() => <Host />);
  await vi.waitFor(() => expect(actionOf(m.host, "2 件が残っています")).toContain(LEFT));
});

test("隠れている間は受け取らず、見えたときに知らせる", async () => {
  const core = notices();
  const m = await mount(() => <Host />);
  const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  onTestFinished(() => visible.mockRestore());
  const before = core.asked;
  core.text = "3 件が残っています";
  await removed("3 件が残っています", false);
  expect([core.asked, m.host.textContent?.includes("3 件が残っています")]).toEqual([before, false]);
  visible.mockReturnValue("visible");
  await run(() => document.dispatchEvent(new Event("visibilitychange")));
  await vi.waitFor(() => expect(actionOf(m.host, "3 件が残っています")).toContain(LEFT));
});
