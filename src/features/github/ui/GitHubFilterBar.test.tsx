import { expect, onTestFinished, test, vi } from "vitest";
import type { GitHubListFilter } from "@shared/github/types";
import { defaultGitHubFilter, githubSearchText } from "@shared/github/searchQuery";
import { swapContributions } from "@/foundation/ui/points";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { GitHubFilterBar } from "./GitHubFilterBar";

installMemoryStorage();

async function open() {
  onTestFinished(swapContributions([]));
  vi.useFakeTimers();
  const asked: Partial<GitHubListFilter>[] = [];
  const props = { filter: defaultGitHubFilter("issue") };
  const m = await mount(() => <GitHubFilterBar {...props} meta={undefined} total={null} loading={false} onChange={(patch) => asked.push(patch)} onKind={() => {}} onRefresh={() => {}} onNewIssue={() => {}} />);
  const input = () => m.host.querySelector<HTMLInputElement>(".github-search input")!;
  return {
    asked,
    text: () => input().value,
    type: (value: string) =>
      run(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), value);
        input().dispatchEvent(new Event("input", { bubbles: true }));
      }),
    wait: (ms: number) => run(() => vi.advanceTimersByTime(ms)),
    set: (patch: Partial<GitHubListFilter>) => ((props.filter = { ...props.filter, ...patch }), m.draw()),
    committed: () => githubSearchText(props.filter),
  };
}

test("チップ・種類が変わったら検索の文をそろえる", async () => {
  const t = await open();
  expect(t.text()).toBe(t.committed());
  await t.set({ labels: ["bug"] });
  expect(t.text()).toBe(t.committed());
  expect(t.text()).toContain("bug");
  await t.set(defaultGitHubFilter("pr"));
  expect(t.text()).toBe(t.committed());
});

test("打った文は止まってから当て、当たったあとも同じ意味なら書き方を崩さない", async () => {
  const t = await open();
  await t.type("label:bug   is:open 直す");
  await t.wait(400);
  expect(t.asked).toEqual([]);
  await t.wait(100);
  expect(t.asked).toHaveLength(1);
  await t.set(t.asked[0]);
  expect(t.text()).toBe("label:bug   is:open 直す");
  await t.wait(1000);
  expect(t.asked).toHaveLength(1);
});

test("打っている途中でチップを変えたら、文はチップに合わせて、打ちかけは当てない", async () => {
  const t = await open();
  await t.type("直");
  await t.set({ labels: ["bug"] });
  expect(t.text()).toBe(t.committed());
  await t.wait(1000);
  expect(t.asked).toEqual([]);
});
