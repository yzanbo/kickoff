import assert from "node:assert/strict";
import { test } from "vitest";
import type { RecentEntry } from "@/features/palette/ui";
import { aiOpenedFileRecent, diffRecentRef, filePathOf, fileRecentRef, recentFilesToShow, splitPath } from "./filePaletteModel";

const opened = (projectId: number, path: string, worktree: string | null): RecentEntry => ({ ...fileRecentRef(projectId, path, worktree), at: 1, weight: 1 });

test("fileRecentRef・filePathOf: id にプロジェクトを入れ、パスに : があっても読み戻せる", () => {
  const ref = fileRecentRef(3, "docs/a:b.md", "/wt");
  assert.deepEqual(ref, { kind: "file", id: "3:docs/a:b.md", projectId: 3, worktree: "/wt" });
  assert.equal(filePathOf(ref), "docs/a:b.md");
});

test("splitPath: 名前とフォルダに分ける（いちばん上のファイルのフォルダは空）", () => {
  assert.deepEqual(splitPath("src/features/palette/ui/sources.ts"), { name: "sources.ts", dir: "src/features/palette/ui" });
  assert.deepEqual(splitPath("README.md"), { name: "README.md", dir: "" });
});

test("recentFilesToShow: いま探している作業場所のものは一覧にあるものだけ、ほかの作業場所・プロジェクトのものは確かめずに残す", () => {
  const entries = [opened(1, "a.ts", null), opened(1, "gone.ts", null), opened(1, "gone.ts", "/wt"), opened(2, "gone.ts", null)];
  const kept = recentFilesToShow(entries, { projectId: 1, worktree: null, files: new Set(["a.ts"]) });
  assert.deepEqual(
    kept.map((e) => `${e.projectId}:${filePathOf(e)}@${e.worktree ?? ""}`),
    ["1:a.ts@", "1:gone.ts@/wt", "2:gone.ts@"],
  );
  // 一覧を読む前は除かない
  assert.equal(recentFilesToShow(entries, null).length, 4);
});

test("aiOpenedFileRecent: AI が開いたファイルは「ファイル」、差分はファイルの「変更」、ファイルを指さない差分は「変更」の画面（作業場所はチャットのもの）", () => {
  const view = (projectId: number) => ({ kind: "view", id: `${projectId}:changes`, projectId });
  const common = { project_id: 2, worktree: "/wt", place: null, lineage: [] };
  assert.deepEqual(aiOpenedFileRecent({ kind: "file", ...common, path: "src/a.ts", line: 3 }, view), fileRecentRef(2, "src/a.ts", "/wt"));
  assert.deepEqual(aiOpenedFileRecent({ kind: "diff", ...common, path: "src/a.ts" }, view), diffRecentRef(2, "src/a.ts", "/wt"));
  assert.equal(filePathOf(diffRecentRef(2, "src/a.ts", null)), "src/a.ts");
  assert.deepEqual(aiOpenedFileRecent({ kind: "diff", ...common, path: null }, view), { kind: "view", id: "2:changes", projectId: 2 });
  assert.equal(aiOpenedFileRecent({ kind: "commit", project_id: 2, worktree: null, hash: "abc", path: null, lineage: [] }, view), null);
});
