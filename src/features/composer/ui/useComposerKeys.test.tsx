import { expect, test, vi } from "vitest";
import { mount, run } from "@/foundation/ui/testing/render";
import { useComposerKeys } from "./composerKeys";

type Keys = ReturnType<typeof useComposerKeys>;

async function setup() {
  vi.useFakeTimers();
  const onStop = vi.fn();
  let keys!: Keys;
  let busy = true;
  function Part({ busy, tell }: { busy: boolean; tell: (k: Keys) => void }) {
    const k = useComposerKeys({ busy, onStop });
    tell(k);
    return <textarea onKeyDown={(e) => void k.onKeyDown(e)} />;
  }
  const m = await mount(() => <Part busy={busy} tell={(k) => (keys = k)} />);
  const esc = () => run(() => m.host.querySelector("textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })));
  return { m, onStop, esc, armed: () => keys.stopArmed, wait: (ms: number) => run(() => vi.advanceTimersByTime(ms)), setBusy: (next: boolean) => ((busy = next), m.draw()) };
}

test("中断のキーは 2 回で中断する。間が空いたら数え直す", async () => {
  const t = await setup();
  await t.esc();
  await t.wait(2000);
  expect(t.armed()).toBe(false);
  await t.esc();
  expect({ armed: t.armed(), stops: t.onStop.mock.calls.length }).toEqual({ armed: true, stops: 0 });
  await t.esc();
  expect({ armed: t.armed(), stops: t.onStop.mock.calls.length }).toEqual({ armed: false, stops: 1 });
});

test("1 回目のあとにタブを裏へ回して戻しても、待ちは時間で消え、次の 1 回では中断しない", async () => {
  const t = await setup();
  await t.esc();
  await t.m.toBack();
  await t.wait(60_000);
  await t.m.toFront();
  await t.wait(60_000);
  const armed = t.armed();
  await t.esc();
  expect({ armed, stops: t.onStop.mock.calls.length }).toEqual({ armed: false, stops: 0 });
});

test("1 回目のあとに作業が終わったら待ちを消し、次の作業を 1 回で中断しない", async () => {
  const t = await setup();
  await t.esc();
  await t.setBusy(false);
  await t.setBusy(true);
  const armed = t.armed();
  await t.esc();
  expect({ armed, stops: t.onStop.mock.calls.length }).toEqual({ armed: false, stops: 0 });
});
