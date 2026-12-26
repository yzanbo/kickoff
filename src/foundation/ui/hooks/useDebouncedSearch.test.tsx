import { expect, test, vi } from "vitest";
import { mount, run } from "@/foundation/ui/testing/render";
import { useDebouncedSearch } from "./useDebouncedSearch";

test("打つのが止まってから探し、空にしたらすぐ空へ戻して、打ち直しても前の結果を見せない", async () => {
  vi.useFakeTimers();
  const waiting = new Map<string, (found: string[]) => void>();
  const search = (q: string) => new Promise<string[]>((resolve) => waiting.set(q, resolve));
  const seen: string[] = [];
  function Part({ query, tell }: { query: string; tell: (text: string) => void }) {
    const { results, loading } = useDebouncedSearch(query, search);
    tell(`${query}:${results.join(",")}${loading ? "…" : ""}`);
    return null;
  }
  let query = "";
  const m = await mount(() => <Part query={query} tell={(text) => seen.push(text)} />);
  const type = async (next: string) => {
    seen.length = 0;
    query = next;
    await m.draw();
  };
  expect(seen.at(-1)).toBe(":");

  await type("a");
  expect(seen.at(-1)).toBe("a:…");
  await run(() => vi.advanceTimersByTime(199));
  expect(waiting.size).toBe(0);
  await run(() => vi.advanceTimersByTime(1));
  await run(() => waiting.get("a")!(["甲"]));
  expect(seen.at(-1)).toBe("a:甲");

  // 打ち足している間は、前の結果を出したまま
  await type("ab");
  expect(seen.at(-1)).toBe("ab:甲…");
  await run(() => vi.advanceTimersByTime(200));

  // 空にしたら、待っている答えが届いても出さない
  await type("  ");
  expect(seen.at(-1)).toBe("  :");
  await run(() => waiting.get("ab")!(["乙"]));
  expect(seen.at(-1)).toBe("  :");
  await type("c");
  expect(seen.some((text) => text.includes("甲") || text.includes("乙"))).toBe(false);
});
