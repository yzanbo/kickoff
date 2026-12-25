import { expect, onTestFinished, test, vi } from "vitest";
import type { DbConnection } from "@shared/database/types";
import { setAskHost } from "@/foundation/ui/kit/ask";
import { mount, run } from "@/foundation/ui/testing/render";
import { useSqlWrite } from "./useSqlWrite";

const connection = { id: 1, name: "db", environment: "dev", engine: "postgres", read_only: true, write_check: "dangerous" } as DbConnection;
const TEN_MINUTES = 10 * 60_000;

async function open() {
  vi.useFakeTimers();
  setAskHost((req) => void (req.kind === "prompt" && req.resolve("開発", [], "")));
  onTestFinished(() => setAskHost(undefined));
  let write!: ReturnType<typeof useSqlWrite>;
  function Part({ pending, tell }: { pending: boolean; tell: (w: ReturnType<typeof useSqlWrite>) => void }) {
    tell(useSqlWrite(connection, pending));
    return null;
  }
  let pending = false;
  const m = await mount(() => <Part pending={pending} tell={(w) => (write = w)} />);
  await run(() => write.start());
  expect(write.on).toBe(true);
  return { write: () => write, setPending: (next: boolean) => ((pending = next), m.draw()), wait: (ms: number) => run(() => vi.advanceTimersByTime(ms)) };
}

test("10 分何もしなければ読み取り専用に戻し、何かしたら数え直す", async () => {
  const t = await open();
  await t.wait(TEN_MINUTES - 1000);
  await run(() => t.write().touch());
  await t.wait(TEN_MINUTES - 1000);
  expect(t.write().on).toBe(true);
  await t.wait(1000);
  expect(t.write().on).toBe(false);
  // もう一度始めたら、また 10 分
  await run(() => t.write().start());
  await t.wait(TEN_MINUTES - 1000);
  expect(t.write().on).toBe(true);
});

test("トランザクションの途中で時間が来たら、終わるまで待ってから戻す", async () => {
  const t = await open();
  await t.setPending(true);
  await t.wait(TEN_MINUTES);
  expect(t.write().on).toBe(true);
  await t.setPending(false);
  expect(t.write().on).toBe(false);
});

test("時間が来たあとでも、トランザクションの途中で何かしたら数え直す", async () => {
  const t = await open();
  await t.setPending(true);
  await t.wait(TEN_MINUTES);
  await run(() => t.write().touch());
  await t.setPending(false);
  expect(t.write().on).toBe(true);
});
