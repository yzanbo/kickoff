import { createRef } from "react";
import { expect, test, vi } from "vitest";
import { mount, run } from "@/foundation/ui/testing/render";
import { DiffStack } from "./DiffStack";

test("差分の縦の並び: 頼まれたファイルへ、一覧が届いてから 1 回だけ移り、番号が変わったら同じファイルでももう一度移る", async () => {
  vi.stubGlobal("CSS", { escape: (text: string) => text });
  const moved = vi.fn();
  const scroller = createRef<HTMLDivElement>();
  const props = { files: [] as { path: string }[], focus: undefined as string | undefined, focusAt: undefined as number | undefined };
  const m = await mount(() => (
    <div ref={scroller}>
      <DiffStack
        {...props}
        scroller={scroller}
        openAllMax={0}
        section={(file, fold) => (
          <div data-change-path={file.path} data-open={fold.override ?? fold.byDefault} ref={(el) => void (el && (el.scrollIntoView = () => moved(file.path)))} />
        )}
      />
    </div>
  ));
  const set = async (next: Partial<typeof props>) => {
    Object.assign(props, next);
    await m.draw();
    await run(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  };
  await set({ focus: "b.txt", focusAt: 1 });
  expect(moved).not.toHaveBeenCalled();
  await set({ files: [{ path: "a.txt" }, { path: "b.txt" }] });
  expect(moved.mock.calls).toEqual([["b.txt"]]);
  expect(m.host.querySelector('[data-change-path="b.txt"]')?.getAttribute("data-open")).toBe("true");
  await set({ files: [{ path: "a.txt" }, { path: "b.txt" }, { path: "c.txt" }] });
  expect(moved).toHaveBeenCalledTimes(1);
  await set({ focusAt: 2 });
  expect(moved.mock.calls).toEqual([["b.txt"], ["b.txt"]]);
});
