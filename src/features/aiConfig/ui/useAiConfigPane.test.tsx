import { expect, onTestFinished, test, vi } from "vitest";
import { makeProject } from "@shared/projects/testing";
import type { ProjectViewContext } from "@/features/projects/ui";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { swapContributions } from "@/foundation/ui/points";
import { mount, run } from "@/foundation/ui/testing/render";
import { useAiConfigPane } from "./useAiConfigPane";

type Pane = ReturnType<typeof useAiConfigPane>;
const PROJECT = makeProject(9006);

function Part({ worktree, tell }: { worktree: string | null; tell: (p: Pane) => void }) {
  tell(useAiConfigPane({ project: PROJECT, place: "toolPanel", view: "aiConfig", worktree, setWorktree: () => {}, stale: false } as ProjectViewContext));
  return null;
}

async function open() {
  onTestFinished(swapContributions([]));
  const lists: string[] = [];
  // ファイルの答えは、テストが返すまで待たせる
  const files: { url: string; answer: (content: string) => Promise<void> }[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input, "http://localhost");
    const at = url.searchParams.get("worktree") ?? "本体";
    if (url.pathname.endsWith("/list")) {
      lists.push(at);
      return Response.json({ sections: [], worktree: null, is_common: false, busy_chats: 0 });
    }
    if (url.pathname.endsWith("/snapshots")) return Response.json({ snapshots: [] });
    return new Promise<Response>((resolve) => {
      const path = url.searchParams.get("path") ?? "";
      files.push({
        url: `${at}:${path}`,
        answer: (content) => run(() => resolve(Response.json({ path, display_path: path, real_path: path, scope: "project", format: "text", content, hash: content, read_only: false, merge_on_save: false, notices: [], shared_with: [], symlink: null }))),
      });
    });
  });
  const at = { pane: undefined as unknown as Pane, worktree: null as string | null };
  const m = await mount(() => <Part worktree={at.worktree} tell={(p) => (at.pane = p)} />);
  const move = async (worktree: string | null) => {
    at.worktree = worktree;
    await m.draw();
  };
  const shown = () => ({ path: at.pane.selectedPath, content: at.pane.file?.content ?? null, draft: at.pane.draft, loading: at.pane.loadingFile });
  return { at, m, lists, files, move, shown };
}
const EMPTY = { path: null, content: null, draft: "", loading: false };

test("作業場所を替えたら、一覧を読み直し、右側の中身（選んだファイル・下書き・知らせ・履歴）を空に戻す", async () => {
  const { at, files, lists, move, shown } = await open();
  await run(() => void at.pane.openPath("a.md"));
  await files[0].answer("中身");
  await run(() => {
    at.pane.setDraft("書きかけ");
    at.pane.setRevealed(true);
  });
  expect(shown()).toEqual({ path: "a.md", content: "中身", draft: "書きかけ", loading: false });
  await move("/w/b");
  expect({ ...shown(), revealed: at.pane.revealed, dirty: at.pane.dirty }).toEqual({ ...EMPTY, revealed: false, dirty: false });
  expect(lists).toEqual(["本体", "/w/b"]);
});

test("作業場所を替えたあとに届いた、前の作業場所の答えは使わない（行って戻っても）", async () => {
  const { at, files, move, shown } = await open();
  await run(() => void at.pane.openPath("a.md"));
  await move("/w/b");
  await files[0].answer("本体の中身");
  expect(shown()).toEqual(EMPTY);
  await run(() => void at.pane.openPath("a.md"));
  await move(null);
  await move("/w/b");
  await files[1].answer("前に頼んだ中身");
  expect(shown()).toEqual(EMPTY);
});

test("外から変わった知らせの静かな読み直しも、作業場所を替えたら捨てる", async () => {
  const { at, files, move, shown } = await open();
  await run(() => void at.pane.openPath("a.md"));
  await files[0].answer("前");
  await run(() => publishServerEvent({ type: "ai_config_changed", project_id: PROJECT.id, scope: "project", path: "a.md" }));
  expect(files).toHaveLength(2);
  await move("/w/b");
  await run(() => void at.pane.openPath("a.md"));
  await files[2].answer("b の中身");
  await files[1].answer("本体の新しい中身");
  expect(shown()).toMatchObject({ content: "b の中身", draft: "b の中身" });
});

test("読んでいる途中で裏へ回して戻しても、読み込み中のまま止まらず、開いたファイルが出る", async () => {
  const { at, files, m, shown } = await open();
  await run(() => void at.pane.openPath("a.md"));
  await m.toBack();
  await m.toFront();
  await files[0].answer("中身");
  expect(shown()).toMatchObject({ path: "a.md", content: "中身", loading: false });
});
