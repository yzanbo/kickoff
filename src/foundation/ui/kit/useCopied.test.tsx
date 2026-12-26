import { expect, test, vi } from "vitest";
import { mount, run } from "@/foundation/ui/testing/render";
import { useCopied } from "./useCopied";

test("続けてコピーしたら、2 回目から 1.5 秒は「コピーしました」を出したままにする", async () => {
  vi.useFakeTimers();
  let state!: ReturnType<typeof useCopied>;
  function Part({ tell }: { tell: (s: ReturnType<typeof useCopied>) => void }) {
    tell(useCopied());
    return null;
  }
  await mount(() => <Part tell={(s) => (state = s)} />);
  const copy = () => run(() => state.copy(async () => {}));
  const wait = (ms: number) => run(() => vi.advanceTimersByTime(ms));
  await copy();
  await wait(1000);
  await copy();
  await wait(1000);
  expect(state.copied).toBe(true);
  await wait(500);
  expect(state.copied).toBe(false);
});
