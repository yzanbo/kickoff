// タスクの GitHub PR・Issue 紐づけの追加・解除（GitHub への接続確認からは独立して保存・解除する）
import type { Project } from "@shared/projects/types";
import { parseTaskGitHubUrl, taskGitHubLinkLabel, type TaskGitHubLink } from "@shared/tasks/githubLinks";
import type { Actor } from "@shared/tasks/types";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { TaskService } from "./service";

export function createGitHubLinkEdits(s: TaskService) {
  return {
    async add(project: Project, number: number, rawUrl: string, actor: Actor): Promise<TaskGitHubLink> {
      const t = s.require(project, number);
      const parsed = parseTaskGitHubUrl(rawUrl);
      if (!parsed.ok) throw new Invalid(parsed.error);
      const v = parsed.value;
      const same = s.githubLinks.findSame(t.id, v.host, v.repo_key, v.kind, v.number);
      if (same) throw new Conflict(`既にこのタスクに紐づけられています（${taskGitHubLinkLabel(same)}）`);
      const added = s.githubLinks.add(t.id, v);
      s.records.events.add(t.id, actor, { kind: "github_link_added", repo: added.repo, link_kind: added.kind, number: added.number, url: added.url });
      await s.afterTaskChange(project, t);
      return added;
    },

    async remove(project: Project, number: number, linkId: number, actor: Actor): Promise<void> {
      const t = s.require(project, number);
      const existing = s.githubLinks.get(t.id, linkId);
      if (!existing) throw new NotFound("GitHub の紐づけが見つかりません");
      s.githubLinks.remove(linkId);
      s.records.events.add(t.id, actor, { kind: "github_link_removed", repo: existing.repo, link_kind: existing.kind, number: existing.number, url: existing.url });
      await s.afterTaskChange(project, t);
    },
  };
}
