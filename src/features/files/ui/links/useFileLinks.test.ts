import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { openTargets, type OpenTarget, type OpenTargetHandler } from "@/foundation/ui/navigation/open";
import type { OpenScope } from "@/foundation/ui/navigation/openScope";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { fileOpenItems } from "./linkPlace";
import { fileLinksFor } from "./useFileLinks";

const files = { files: ["README.md", "src/a.ts"], ignored: [], empty_dirs: [], truncated: false };

/** いつもの受け手（ツールパネル）と、ファイルを受ける範囲。どちらに届いたかを並べる */
function setup(accepts = true) {
  vi.stubGlobal("location", { hash: "#/projects/1" });
  const usual: OpenTarget[] = [];
  const scoped: OpenTarget[] = [];
  const handler: OpenTargetHandler<"file"> = { kind: "file", open: (target) => (usual.push(target), true) };
  useTestContributions([openTargets.item(handler)]);
  const scope: OpenScope = { label: "範囲", accepts: (target) => accepts && target.kind === "file", open: (target) => void scoped.push(target) };
  const linksOf = (common = false) => fileLinksFor({ files, root: "/repo-wt", projectId: 1, worktree: "/repo-wt", chatId: 2, common, setting: "toolPanel", scope, canWindow: true });
  return { usual, scoped, linksOf };
}

test("fileLinksFor: 開く範囲がファイルを受けるなら、変わったかを調べずに、その作業場所の中身を範囲で開く", () => {
  const { usual, scoped, linksOf } = setup();
  const links = linksOf();
  links.open({ path: "src/a.ts", line: 3 });
  links.open({ path: "README.md" });
  assert.deepEqual(scoped, [
    { kind: "file", projectId: 1, path: "src/a.ts", line: 3, worktree: "/repo-wt" },
    { kind: "file", projectId: 1, path: "README.md", worktree: "/repo-wt" },
  ]);
  assert.deepEqual(usual, []);
  // ⌘ を押しながらでも範囲で開く（openByClick は、これが null なら open を呼ぶ）
  assert.equal(links.openInEditor, null);
  assert.equal(links.place, "scope");
});

test("fileLinksFor: 範囲の中でも、右クリックで名指しした「ツールパネルのファイルで開く」は本体で開く", () => {
  const { usual, scoped, linksOf } = setup();
  fileOpenItems(linksOf())
    .find((item) => item.place === "toolPanel")
    ?.open({ path: "README.md" });
  assert.deepEqual([usual.length, scoped.length], [1, 0]);
  assert.deepEqual(
    fileOpenItems(linksOf(true)).map((item) => item.place),
    ["scope"],
  );
});

test("fileLinksFor: 範囲がファイルを受けなければ、設定の開き先のまま", () => {
  const { usual, scoped, linksOf } = setup(false);
  const links = linksOf();
  assert.equal(links.place, "toolPanel");
  links.open({ path: "src/a.ts", line: 3 });
  assert.deepEqual([usual.length, scoped.length], [1, 0]);
});
