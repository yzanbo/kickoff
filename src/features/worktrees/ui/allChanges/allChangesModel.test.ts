import assert from "node:assert/strict";
import { test } from "vitest";
import type { ProjectChanges, WorkplaceChanges } from "@shared/worktrees/types";
import {
  allChangesSelectedText,
  arrangeSections,
  chatsAt,
  countParts,
  hasLeftovers,
  isQuietSection,
  leftPlaceCount,
  liveSelection,
  parseAllChangesSelected,
  projectTotals,
  shownCounts,
  splitWorkplaces,
  type AllChangesSelection,
} from "./allChangesModel";

const place = (worktree: string | null, patch: Partial<WorkplaceChanges> = {}): WorkplaceChanges => ({ worktree, branch: worktree ? `feat/${worktree}` : "main", changes: 0, unpushed: 0, only_here: 0, has_remote: true, missing: false, ...patch });
const project = (id: number, workplaces: WorkplaceChanges[], patch: Partial<ProjectChanges> = {}): ProjectChanges => ({ project_id: id, repo: true, workplaces, error: null, ...patch });

test("shownCounts: リモートがなければプッシュの数を出さず、本体にはこのブランチにしかないコミットを出さない", () => {
  assert.deepEqual(shownCounts(place("/w", { changes: 1, unpushed: 2, only_here: 3 })), { changes: 1, unpushed: 2, only_here: 3 });
  assert.deepEqual(shownCounts(place("/w", { unpushed: 2, only_here: 3, has_remote: false })), { changes: 0, unpushed: 0, only_here: 3 });
  assert.deepEqual(shownCounts(place(null, { unpushed: 2, only_here: 30 })), { changes: 0, unpushed: 2, only_here: 0 });
});

test("countParts: 0 の数は出さず、変更・未プッシュ・消すと失うの順", () => {
  assert.deepEqual(
    countParts({ only_here: 1, changes: 3, unpushed: 0 }).map((p) => p.text),
    ["変更 3", "消すと失う 1"],
  );
  assert.deepEqual(countParts({ changes: 0, unpushed: 0, only_here: 0 }), []);
});

test("hasLeftovers・splitWorkplaces: 出す数があるか、フォルダのなくなったワークツリーを残っているものにし、並びは保つ", () => {
  const main = place(null, { only_here: 5 });
  const busy = place("/a", { unpushed: 1 });
  const gone = place("/g", { missing: true });
  const clean = place("/c");
  const local = place("/l", { unpushed: 4, has_remote: false });
  assert.deepEqual([main, busy, gone, clean, local].map(hasLeftovers), [false, true, true, false, false]);
  const { left, clean: quiet } = splitWorkplaces([main, busy, gone, clean, local]);
  assert.deepEqual(left.map((w) => w.worktree), ["/a", "/g"]);
  assert.deepEqual(quiet.map((w) => w.worktree), [null, "/c", "/l"]);
});

test("projectTotals・leftPlaceCount: 出す数だけを足し、残っている作業場所を数える", () => {
  const p = project(1, [place(null, { changes: 2, only_here: 9 }), place("/a", { changes: 1, unpushed: 2, only_here: 2 }), place("/c")]);
  assert.deepEqual(projectTotals(p), { changes: 3, unpushed: 2, only_here: 2 });
  assert.equal(leftPlaceCount([p, project(2, [place(null)]), project(3, [place("/g", { missing: true })])]), 3);
});

test("arrangeSections: 残っている・数えている途中・数えられなかった欄を上に、何もない・Git でない欄を下にまとめ、どちらも渡した順", () => {
  const projects = [
    { id: 5, name: "何もない" },
    { id: 3, name: "残っている" },
    { id: 9, name: "まだ" },
    { id: 4, name: "Git でない" },
    { id: 7, name: "失敗" },
  ];
  const counts = new Map<number, ProjectChanges>([
    [5, project(5, [place(null)])],
    [3, project(3, [place(null, { changes: 1 })])],
    [4, project(4, [], { repo: false })],
    [7, project(7, [], { error: "git が見つかりません" })],
  ]);
  const { shown, quiet } = arrangeSections(projects, counts);
  assert.deepEqual(
    shown.map((s) => [s.projectId, s.state]),
    [
      [3, "left"],
      [9, "loading"],
      [7, "error"],
    ],
  );
  assert.deepEqual(
    quiet.map((s) => [s.projectId, s.state]),
    [
      [5, "clean"],
      [4, "plain"],
    ],
  );
});

test("isQuietSection: 何もない・Git でない欄だけが見るもののない欄（数えている途中・数えられなかった欄は見るもの）", () => {
  assert.deepEqual(
    (["loading", "error", "left", "clean", "plain"] as const).filter((state) => isQuietSection({ state })),
    ["clean", "plain"],
  );
});

test("parseAllChangesSelected・allChangesSelectedText: 本体はフォルダを空にして行き来し、形が違えば null", () => {
  const cases: [AllChangesSelection, string][] = [
    [{ projectId: 3, worktree: null }, "3:"],
    [{ projectId: 3, worktree: "/x/repo-worktrees/feat:a" }, "3:/x/repo-worktrees/feat:a"],
  ];
  for (const [selection, text] of cases) {
    assert.equal(allChangesSelectedText(selection), text);
    assert.deepEqual(parseAllChangesSelected(text), selection);
  }
  assert.equal(parseAllChangesSelected(""), null);
  assert.equal(parseAllChangesSelected("x:/a"), null);
});

test("liveSelection: 数え終えたプロジェクトにもうない作業場所は外し、数える前・数えられなかったときはそのまま", () => {
  const s: AllChangesSelection = { projectId: 1, worktree: "/a" };
  assert.equal(liveSelection(s, new Map()), s);
  assert.equal(liveSelection(s, new Map([[1, project(1, [place(null), place("/a")])]])), s);
  assert.equal(liveSelection(s, new Map([[1, project(1, [place(null)])]])), null);
  assert.equal(liveSelection(s, new Map([[1, project(1, [], { error: "x" })]])), s);
  assert.equal(liveSelection(null, new Map()), null);
});

test("chatsAt: その作業場所で動くチャットだけ（本体は worktree_path が null のもの）", () => {
  const chats = [
    { id: 1, worktree_path: null },
    { id: 2, worktree_path: "/a" },
    { id: 3, worktree_path: null },
  ];
  assert.deepEqual(
    chatsAt(chats, null).map((c) => c.id),
    [1, 3],
  );
  assert.deepEqual(
    chatsAt(chats, "/a").map((c) => c.id),
    [2],
  );
});
