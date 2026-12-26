import { expect, test, vi } from "vitest";
import { mount, run } from "@/foundation/ui/testing/render";
import { Collapse } from "./Collapse";

async function open(initial: boolean) {
  vi.useFakeTimers();
  const props = { open: initial };
  const m = await mount(() => <Collapse {...props}>中身</Collapse>);
  return {
    // 描いた結果（null は中身を外している。open は高さを開いている）
    state: () => {
      const el = m.host.querySelector(".collapse");
      return el && (el.classList.contains("open") ? "open" : "closed");
    },
    set: (next: boolean) => ((props.open = next), m.draw()),
    wait: (ms: number) => run(() => vi.advanceTimersByTime(ms)),
    transitionEnd: () => run(() => m.host.querySelector(".collapse")!.dispatchEvent(new Event("transitionend", { bubbles: true }))),
  };
}

test("開くときは閉じた高さで描いてから開き、閉じるときは動きが終わるまで中身を残す", async () => {
  const t = await open(false);
  expect(t.state()).toBeNull();
  await t.set(true);
  expect(t.state()).toBe("closed");
  await t.wait(50);
  expect(t.state()).toBe("open");
  await t.transitionEnd();
  expect(t.state()).toBe("open");

  await t.set(false);
  expect(t.state()).toBe("closed");
  await t.transitionEnd();
  expect(t.state()).toBeNull();
});

test("動きの終わりの知らせが来なくても外し、閉じる途中で開き直したら外さない", async () => {
  const t = await open(true);
  expect(t.state()).toBe("open");
  await t.set(false);
  await t.wait(300);
  await t.set(true);
  await t.wait(500);
  expect(t.state()).toBe("open");
  await t.set(false);
  await t.wait(400);
  expect(t.state()).toBeNull();
});

test("動きを減らす設定なら、閉じたらすぐ外す", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const t = await open(true);
  await t.set(false);
  expect(t.state()).toBeNull();
});
