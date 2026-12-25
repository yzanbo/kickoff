import { expect, test } from "vitest";
import { mount, run } from "@/foundation/ui/testing/render";
import { resizeTo } from "@/foundation/ui/testing/resizeObserver";
import { useHorizontalScroller } from "./useHorizontalScroller";

const SAME = "同じ中身";
// 定型文の列と同じく、隠している間は何も描かない
function Row({ shown }: { shown: boolean }) {
  const { ref, edges, onScroll } = useHorizontalScroller(SAME);
  return shown ? <div ref={ref} onScroll={onScroll} data-end={edges.end} /> : null;
}

const overflowing = (el: Element) => Object.defineProperties(el, { scrollWidth: { value: 500 }, clientWidth: { value: 100 } });
const wheel = (el: Element) => run(() => el.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, bubbles: true, cancelable: true })));

test("隠していた定型文の列を出しても、縦のホイールで横に動き、端の先に続きがあるかを測る", async () => {
  let shown = false;
  const m = await mount(() => <Row shown={shown} />);
  shown = true;
  await m.draw();
  const el = overflowing(m.host.querySelector("div")!);
  await wheel(el);
  await run(() => resizeTo(el, 100, 20));
  expect([el.scrollLeft, el.getAttribute("data-end")]).toEqual([40, "true"]);
});

test("出し直した列でも、1 回のホイールで 1 回分だけ動く", async () => {
  let shown = true;
  const m = await mount(() => <Row shown={shown} />, { strict: true });
  shown = false;
  await m.draw();
  shown = true;
  await m.draw();
  const el = overflowing(m.host.querySelector("div")!);
  await wheel(el);
  expect(el.scrollLeft).toBe(40);
});
