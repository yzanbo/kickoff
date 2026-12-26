import { useRef } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import type { QueuedMessage } from "@shared/chat/types";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { resizeTo } from "@/foundation/ui/testing/resizeObserver";
import type { QueueController } from "./queueController";
import { useQueuedEdits } from "./useQueuedEdits";

test("書き直す欄: 幅が変わって折り返しが変わったら高さを測り直す。そのときは一覧を動かさない", async () => {
  installMemoryStorage();
  vi.stubGlobal("fetch", async () => Response.json({}));
  const scroll = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scroll });
  onTestFinished(() => void Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView"));
  let height = 40;
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => height);
  const queue = [{ id: "m1", text: "長い指示", attachments: [] }] as unknown as QueuedMessage[];
  let edit!: ReturnType<typeof useQueuedEdits>;
  function Part({ tell }: { tell: (e: ReturnType<typeof useQueuedEdits>) => void }) {
    const list = useRef<HTMLDivElement>(null);
    const e = useQueuedEdits(9004, queue, list, {} as QueueController, { active: true });
    tell(e);
    return <div ref={list}>{Object.keys(e.edits).map((id) => <div key={id} className="queued-row editing" data-id={id} />)}</div>;
  }
  const m = await mount(() => <Part tell={(e) => (edit = e)} />);
  await run(() => edit.start(queue));
  const before = { height: edit.editHeight, scrolls: scroll.mock.calls.length };
  height = 80;
  const row = m.host.querySelector(".queued-row")!;
  await run(() => resizeTo(row, 200, 80));
  expect({ before: before.height, after: edit.editHeight, scrolls: scroll.mock.calls.length - before.scrolls }).toEqual({ before: 50, after: 90, scrolls: 0 });
});
