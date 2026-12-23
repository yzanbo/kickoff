// プロジェクトのテストのデータ（テストからだけ使う）
import type { ProjectGroup } from "@shared/projects/groups";
import type { Project } from "@shared/projects/types";
import { TEST_TIME } from "@shared/foundation/testing/data";

/** プロジェクトのグループ（名前は「PG<id>」、並び順は id） */
export function makeProjectGroup(id: number, patch: Partial<ProjectGroup> = {}): ProjectGroup {
  return { id, name: `PG${id}`, position: id, created_at: TEST_TIME, ...patch };
}

/** プロジェクト（名前は「プロジェクト<id>」、並び順は id） */
export function makeProject(id: number, patch: Partial<Project> = {}): Project {
  return {
    id,
    name: `プロジェクト${id}`,
    repo_path: `/repo/p${id}`,
    provider: "claude",
    reference_paths: [],
    position: id,
    pinned: false,
    archived_at: null,
    hue: 0,
    tags: [],
    group_id: null,
    note_folder: null,
    note_dir: null,
    pre_compact_prompt: null,
    post_compact_prompt: null,
    pre_compact_enabled: true,
    post_compact_enabled: true,
    github_account: null,
    github_remote: null,
    pr_watch: true,
    ci_watch: true,
    kind: null,
    icon_kind: null,
    icon_text: null,
    icon_image_at: null,
    created_at: TEST_TIME,
    ...patch,
  };
}
