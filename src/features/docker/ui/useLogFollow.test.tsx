import { expect, test, vi } from "vitest";
import { mount, run } from "@/foundation/ui/testing/render";
import type { LogRow } from "./dockerLogView";
import { useLogFollow } from "./useLogFollow";

const rowsTo = (n: number): LogRow[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, kind: "line", container: "c", ts: `2026-01-01T00:00:${String(i).padStart(2, "0")}.000000000Z`, text: `行 ${i + 1}` }));

async function open() {
  const setHold = vi.fn();
  let follow!: ReturnType<typeof useLogFollow>;
  function Part({ rows, tell }: { rows: LogRow[]; tell: (f: ReturnType<typeof useLogFollow>) => void }) {
    const f = useLogFollow({ rows, setHold }, rows, { wrap: false, showTime: false });
    tell(f);
    return <div ref={f.bodyRef} />;
  }
  let rows = rowsTo(10);
  const m = await mount(() => <Part rows={rows} tell={(f) => (follow = f)} />);
  return { setHold, follow: () => follow, setRows: (n: number) => ((rows = rowsTo(n)), m.draw()) };
}

test("止めた直後は新しい行が 0 で、そのあとに届いた行だけを数える", async () => {
  const t = await open();
  await run(() => t.follow().pause());
  expect(t.follow()).toMatchObject({ following: false, newCount: 0 });
  await t.setRows(12);
  expect(t.follow().newCount).toBe(2);
  await run(() => t.follow().toLatest());
  expect(t.follow()).toMatchObject({ following: true, newCount: 0 });
});

test("もう止まっているときに止めても、新しい行の数え始めは変わらない", async () => {
  const t = await open();
  await run(() => t.follow().pause());
  await t.setRows(12);
  await run(() => t.follow().pause());
  expect(t.follow().newCount).toBe(2);
  expect(t.setHold.mock.calls).toEqual([[true]]);
});
