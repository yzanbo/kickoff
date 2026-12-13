import assert from "node:assert/strict";
import { test } from "vitest";
import type { RecentEntry } from "@/features/palette/ui";
import { aiOpenedFileRecent, diffRecentRef, fileRecentRef, openedPathsIn, recentFilesToShow, splitPath } from "./filePaletteModel";

const opened = (projectId: number, path: string, worktree: string | null): { entry: RecentEntry } => ({ entry: { ...fileRecentRef(projectId, path, worktree), at: 1, weight: 1 } });

test("fileRecentRef・diffRecentRef: id はパスのまま（: があってもそのまま）で、プロジェクトは自分の欄に持つ", () => {
  assert.deepEqual(fileRecentRef(3, "docs/a:b.md", "/wt"), { kind: "file", id: "docs/a:b.md", projectId: 3, worktree: "/wt" });
  assert.deepEqual(diffRecentRef(3, "src/a.ts", null), { kind: "diff", id: "src/a.ts", projectId: 3, worktree: null });
});

test("splitPath: 名前とフォルダに分ける（いちばん上のファイルのフォルダは空）", () => {
  assert.deepEqual(splitPath("src/features/palette/ui/sources.ts"), { name: "sources.ts", dir: "src/features/palette/ui" });
  assert.deepEqual(splitPath("README.md"), { name: "README.md", dir: "" });
});

test("recentFilesToShow: いま探している作業場所のものは一覧にあるものだけ、ほかの作業場所・プロジェクトのものは確かめずに残す", () => {
  const entries = [opened(1, "a.ts", null), opened(1, "gone.ts", null), opened(1, "gone.ts", "/wt"), opened(2, "gone.ts", null)];
  const kept = recentFilesToShow(entries, { projectId: 1, worktree: null, files: new Set(["a.ts"]) });
  assert.deepEqual(
    kept.map(({ entry: e }) => `${e.projectId}:${e.id}@${e.worktree ?? ""}`),
    ["1:a.ts@", "1:gone.ts@/wt", "2:gone.ts@"],
  );
  // 一覧を読む前は除かない
  assert.equal(recentFilesToShow(entries, null).length, 4);
});

test("aiOpenedFileRecent: AI が開いたファイルは「ファイル」、差分はファイルの「変更」、ファイルを指さない差分は「変更」の画面（作業場所はチャットのもの）", () => {
  const view = (projectId: number) => ({ kind: "view", id: "changes", projectId });
  const common = { project_id: 2, worktree: "/wt", place: null, lineage: [] };
  assert.deepEqual(aiOpenedFileRecent({ kind: "file", ...common, path: "src/a.ts", line: 3 }, view), fileRecentRef(2, "src/a.ts", "/wt"));
  assert.deepEqual(aiOpenedFileRecent({ kind: "diff", ...common, path: "src/a.ts" }, view), diffRecentRef(2, "src/a.ts", "/wt"));
  assert.deepEqual(aiOpenedFileRecent({ kind: "diff", ...common, path: null }, view), { kind: "view", id: "changes", projectId: 2 });
  assert.equal(aiOpenedFileRecent({ kind: "commit", project_id: 2, worktree: null, hash: "abc", path: null, lineage: [] }, view), null);
});

test("openedPathsIn: いま探している作業場所の一覧のうち、そこで最近開いたファイルだけを一覧の順に（本体は worktree を持たない形も同じ）", () => {
  const { worktree: _, ...mainWithout } = opened(1, "c.ts", null).entry;
  const entries = [opened(1, "c.ts", "/wt").entry, opened(1, "a.ts", null).entry, opened(1, "b.ts", "/wt").entry, opened(2, "b.ts", null).entry, opened(1, "gone.ts", null).entry, mainWithout];
  const files = ["a.ts", "b.ts", "c.ts", "d.ts"];
  assert.deepEqual(openedPathsIn(entries, { projectId: 1, worktree: null }, files), ["a.ts", "c.ts"]);
  assert.deepEqual(openedPathsIn(entries, { projectId: 1, worktree: "/wt" }, files), ["b.ts", "c.ts"]);
  assert.deepEqual(openedPathsIn(entries, { projectId: 3, worktree: null }, files), []);
  assert.deepEqual(openedPathsIn([], { projectId: 1, worktree: null }, files), []);
});
