import assert from "node:assert/strict";
import { test } from "vitest";
import { testStore } from "@/app/core/testing/testStore";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { createProjectGroupStore } from "./groups/store";
import { importProject, type ProjectsCtx } from "./service";

test("取り込み: フォルダを調べている間にグループが消えたら、どのグループにも入れずに作る", async () => {
  const store = testStore();
  const groups = createProjectGroupStore(store.db);
  const group = groups.create("仕事");
  // 初めの確かめで見つかったあと、すぐ消えるグループ
  const vanishing: ProjectsCtx["groups"] = {
    ...groups,
    get: (id) => {
      const found = groups.get(id);
      if (found) groups.delete(id);
      return found;
    },
  };
  const ctx: Pick<ProjectsCtx, "projects" | "groups" | "settings"> = { projects: store.projects, groups: vanishing, settings: store.settings };
  const project = await importProject(ctx as ProjectsCtx, { name: "P", path: tempDir(), group_id: group.id, init_git: false });
  assert.equal(project.group_id, null);
});
