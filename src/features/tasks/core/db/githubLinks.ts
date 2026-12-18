// タスクに紐づけた GitHub PR・Issue（task_github_links）の店
import type { DatabaseSync } from "node:sqlite";
import { normalizeGitHubHost } from "@shared/foundation/codeHost";
import type { ParsedTaskGitHubUrl, TaskGitHubLink } from "@shared/tasks/githubLinks";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { taskGitHubLinksTable } from "@/features/tasks/core/tables";

type GitHubLinkRow = ReturnType<ReturnType<typeof taskGitHubLinksTable.on>["list"]>[number];

export interface RestoredGitHubLink {
  host: string;
  repo: string;
  kind: TaskGitHubLink["kind"];
  number: number;
  url: string;
  created_at: string;
}

const toLink = ({ id, host, repo, kind, number, url, created_at }: GitHubLinkRow): TaskGitHubLink => ({
  id,
  host,
  repo,
  kind,
  number,
  url,
  created_at,
});

export function createGitHubLinkStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const links = taskGitHubLinksTable.on(db);
  const deleteAll = db.prepare("DELETE FROM task_github_links WHERE task_id = ?");

  return {
    list: (taskId: number): TaskGitHubLink[] => links.list("task_id = ?", [taskId]).map(toLink),
    get(taskId: number, linkId: number): TaskGitHubLink | undefined {
      const row = links.get(linkId);
      return row && row.task_id === taskId ? toLink(row) : undefined;
    },
    findSame(taskId: number, host: string, repoKey: string, kind: TaskGitHubLink["kind"], number: number): TaskGitHubLink | undefined {
      const row = links.one("task_id = ? AND host = ? AND repo_key = ? AND kind = ? AND number = ?", [taskId, host, repoKey, kind, number]);
      return row ? toLink(row) : undefined;
    },
    add(taskId: number, item: ParsedTaskGitHubUrl): TaskGitHubLink {
      return toLink(
        links.insert({
          task_id: taskId,
          host: item.host,
          repo: item.repo,
          repo_key: item.repo_key,
          kind: item.kind,
          number: item.number,
          url: item.url,
          created_at: clock.iso(),
        }),
      );
    },
    remove: (linkId: number): boolean => links.remove(linkId),
    /** 控えから復元する（重複があれば先に来たものを残す） */
    restore(taskId: number, list: readonly RestoredGitHubLink[]): void {
      tx(db, () => {
        deleteAll.run(taskId);
        const seen = new Set<string>();
        for (const item of list) {
          const host = normalizeGitHubHost(item.host);
          if (!host) continue;
          const repoKey = item.repo.toLowerCase();
          const key = `${host}\0${repoKey}\0${item.kind}\0${item.number}`;
          if (seen.has(key)) continue;
          seen.add(key);
          links.insert({
            task_id: taskId,
            host,
            repo: item.repo,
            repo_key: repoKey,
            kind: item.kind,
            number: item.number,
            url: item.url,
            created_at: item.created_at,
          });
        }
      });
    },
  };
}
