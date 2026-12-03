import assert from "node:assert/strict";
import { test } from "vitest";
import { allProjectsScope, projectScope } from "@shared/snippets/snippets";
import { filterScopeChoices, scopeChoices, scopeLabel, toggleScopeChoice, usedProjectNames, type ScopeProject } from "./snippetScopes";

const project = (id: number, name: string, patch: Partial<ScopeProject> = {}): ScopeProject => ({ id, name, kind: null, archived_at: null, tags: [], ...patch });
const projects: ScopeProject[] = [
  project(9, "共通", { kind: "common" }),
  project(1, "web", { tags: ["Pin"] }),
  project(2, "api", { tags: ["Pin", "仕事"] }),
  project(3, "old", { archived_at: "2026-01-01T00:00:00.000Z", tags: ["古い"] }),
];

test("チェックの一覧: タグ（使っているもの＋範囲だけのもの）→ 共通 → アーカイブしていないプロジェクト。開いているプロジェクトに印", () => {
  const scope = { all_projects: false, project_ids: [2, 3], tags: ["Pin", "消えたタグ"] };
  assert.deepEqual(
    scopeChoices(scope, { projects, here: 1 }).map((c) => [c.label, c.checked]),
    [
      ["#Pin", true],
      ["#古い", false],
      ["#仕事", false],
      ["#消えたタグ", true],
      ["共通（共通のチャット）", false],
      ["web（このプロジェクト）", false],
      ["api", true],
    ],
  );
  assert.deepEqual(
    filterScopeChoices(scopeChoices(scope, { projects, here: null }), "API").map((c) => c.label),
    ["api"],
  );
});

test("チェックの切り替え: 選んだものだけを足し・外し、見えていないもの（アーカイブしたプロジェクト）は残す", () => {
  const scope = { all_projects: false, project_ids: [3], tags: [] };
  const added = toggleScopeChoice(toggleScopeChoice(scope, { kind: "project", value: 1 }, true), { kind: "tag", value: "Pin" }, true);
  assert.deepEqual(added, { all_projects: false, project_ids: [3, 1], tags: ["Pin"] });
  assert.deepEqual(toggleScopeChoice(added, { kind: "project", value: 1 }, false), { all_projects: false, project_ids: [3], tags: ["Pin"] });
});

test("一覧のバッジ: すべては「すべて」、ほかはタグ → 共通 → プロジェクトを「・」でつなぎ、開いているものは「このプロジェクト」。何もなければ「使うプロジェクトなし」", () => {
  assert.equal(scopeLabel(allProjectsScope(), { projects, here: 1 }), "すべて");
  assert.equal(scopeLabel({ all_projects: false, project_ids: [2, 9, 1], tags: ["Pin"] }, { projects, here: 1 }), "#Pin・共通・このプロジェクト・api");
  assert.equal(scopeLabel(projectScope(9), { projects, here: 9 }), "共通");
  assert.equal(scopeLabel(projectScope(3), { projects, here: null }), "old");
  // 一覧にないプロジェクト（ゴミ箱・消した）は出さない
  assert.equal(scopeLabel(projectScope(55), { projects, here: null }), "使うプロジェクトなし");
});

test("いま使うプロジェクト: 選んだプロジェクトとタグから決まる名前（アーカイブは数えない）。すべてなら null", () => {
  assert.equal(usedProjectNames(allProjectsScope(), projects), null);
  assert.deepEqual(usedProjectNames({ all_projects: false, project_ids: [9], tags: ["Pin"] }, projects), ["共通", "web", "api"]);
  assert.deepEqual(usedProjectNames({ all_projects: false, project_ids: [3], tags: ["古い"] }, projects), []);
});
