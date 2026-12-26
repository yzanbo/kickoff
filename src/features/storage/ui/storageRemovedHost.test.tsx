import { expect, test, vi } from "vitest";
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

test("消し終えたら知らせる。残ったものがあるときだけ、見に行く操作を付ける。前の残りがなければ、起動したときは何も出さない", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ text: null }));
  const m = await mount(() => <Host />);
  expect(m.host.textContent).toBe("");
  await run(() => publishServerEvent({ type: "storage_removed", text: "全部を消しました", clean: true }));
  expect(m.host.textContent).toContain("全部を消しました");
  expect(actionOf(m.host, "全部を消しました")).not.toContain(LEFT);
  await run(() => publishServerEvent({ type: "storage_removed", text: "一部を消しました", clean: false }));
  expect(actionOf(m.host, "一部を消しました")).toContain(LEFT);
});

test("前の起動で消し切れなかったものを、起動したときに知らせる", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ text: "2 件が残っています" }));
  const m = await mount(() => <Host />);
  await vi.waitFor(() => expect(actionOf(m.host, "2 件が残っています")).toContain(LEFT));
});
