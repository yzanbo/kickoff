import { expect, onTestFinished, test, vi } from "vitest";
import type { GitCommit, GitFileChange } from "@shared/git/types";
import { swapContributions } from "@/foundation/ui/points";
import { heldResponse } from "@/foundation/ui/testing/heldFetch";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { CommitView } from "./CommitView";
import { CompareView } from "./CompareView";
import type { FileFocus } from "./useHistoryDetail";

installMemoryStorage();

const changes = (...paths: string[]): GitFileChange[] => paths.map((path) => ({ path, kind: "M" }));
const commitOf = (hash: string, file_path?: string): GitCommit => ({ hash, parents: [], author: "a", email: "a@example.com", date: "2026-01-01T00:00:00Z", refs: [], subject: `題 ${hash}`, file_path });
const selectedIn = (host: HTMLElement) => host.querySelector(".diff-path")?.getAttribute("title") ?? host.querySelector(".diff-path")?.textContent ?? null;
const pressFile = (host: HTMLElement, path: string) => run(() => [...host.querySelectorAll<HTMLElement>(".commit-files-body button, .commit-files-body [role=treeitem]")].find((el) => el.textContent?.includes(path))!.click());

async function openCommit() {
  onTestFinished(swapContributions([]));
  vi.stubGlobal("fetch", async (url: string) => {
    const path = String(url);
    if (/\/git\/commits\/[^/]+$/.test(path.split("?")[0])) return Response.json({ body: "", committer: "a", committed_at: "2026-01-01T00:00:00Z", files: changes("a.txt", "b.txt", "c.txt") });
    return heldResponse();
  });
  const props = { commit: commitOf("1111111111"), focus: null as FileFocus | null };
  const m = await mount(() => (
    <CommitView projectId={9243} commit={props.commit} view={{ view: "diff", setView: () => {}, focus: props.focus }} known={undefined} refColor="red" canPick={() => false} onPick={() => {}} />
  ));
  const set = (next: Partial<typeof props>) => (Object.assign(props, next), m.draw());
  const shows = (path: string) => vi.waitFor(() => expect(selectedIn(m.host)).toContain(path));
  const tab = (label: string) => [...m.host.querySelectorAll<HTMLElement>(".commit-line [role=radio], .commit-line button, .commit-line label")].find((el) => el.textContent === label)!;
  return { m, set, shows, press: (path: string) => pressFile(m.host, path), openTab: (label: string) => run(() => tab(label).click()), changesShown: () => m.host.querySelector(".commit-changes") !== null };
}

test("コミットの詳細: 1 つ目のファイルから出し、選んだファイルは同じコミットの間だけ残す", async () => {
  const t = await openCommit();
  await t.shows("a.txt");
  await t.press("b.txt");
  await t.shows("b.txt");
  // 同じコミットを選び直して、絞ったファイルの名前だけが消えても替えない
  await t.set({ commit: commitOf("1111111111") });
  await t.shows("b.txt");
  await t.set({ commit: commitOf("2222222222") });
  await t.shows("a.txt");
});

test("コミットの詳細: 絞ったファイルから出し、そのコミットを選び直して名前が消えても、出しているファイルは替えない", async () => {
  const t = await openCommit();
  await t.set({ commit: commitOf("3333333333", "c.txt") });
  await t.shows("c.txt");
  await t.set({ commit: commitOf("3333333333") });
  await t.shows("c.txt");
});

test("コミットの詳細: 近道で頼まれたら「変更」のタブでそのファイルを出す（同じファイルをもう一度頼まれても）", async () => {
  const t = await openCommit();
  await t.shows("a.txt");
  await t.openTab("コミット");
  expect(t.changesShown()).toBe(false);
  await t.set({ focus: { hash: "1111111111", path: "b.txt" } });
  await t.shows("b.txt");
  await t.press("c.txt");
  await t.shows("c.txt");
  await t.openTab("コミット");
  await t.set({ focus: { hash: "1111111111", path: "b.txt" } });
  await t.shows("b.txt");
  // ほかのコミットへの頼みは、このコミットでは見ない
  await t.press("c.txt");
  await t.set({ focus: { hash: "9999999999", path: "a.txt" } });
  expect(t.changesShown()).toBe(true);
});

test("比べる表示: 読み直しても選んだファイルを残し、なくなったら 1 つ目に移って、戻ってきても移らない", async () => {
  onTestFinished(swapContributions([]));
  let files = changes("a.txt", "b.txt");
  vi.stubGlobal("fetch", async (url: string) => (String(url).split("?")[0].endsWith("/git/compare") ? Response.json({ files }) : heldResponse()));
  let version = 1;
  const m = await mount(() => <CompareView projectId={9245} compare={{ from: commitOf("1111111111"), to: null } as never} view={{ view: "diff", setView: () => {} }} version={version} onClose={() => {}} />);
  const shows = (path: string) => vi.waitFor(() => expect(selectedIn(m.host)).toContain(path));
  const reload = async (next: GitFileChange[]) => {
    files = next;
    version++;
    await m.draw();
    await vi.waitFor(() => expect(m.host.querySelector(".commit-files-head")?.textContent).toContain(`${next.length} 個`));
  };
  await shows("a.txt");
  await pressFile(m.host, "b.txt");
  await shows("b.txt");
  await reload(changes("a.txt", "b.txt", "c.txt"));
  await shows("b.txt");
  await reload(changes("a.txt"));
  await shows("a.txt");
  await reload(changes("a.txt", "b.txt"));
  await shows("a.txt");
});
