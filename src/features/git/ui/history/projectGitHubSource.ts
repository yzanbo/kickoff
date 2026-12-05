// プロジェクトの連携先（GitHub のリポジトリ）を読む関数（拡張点 projectGitHubSources。ルートの持ち主の github が 1 つだけ登録する）。
// 履歴のコミットの「GitHub で開く」が読む
import type { ProjectGitHub } from "@shared/git/types";
import { GITHUB_DEFAULT_HOST, githubWebOrigin } from "@shared/foundation/codeHost";
import { definePoint } from "@/foundation/ui/points";
import { useQuery } from "@/foundation/ui/query";

export interface ProjectGitHubSource {
  projectGitHub(projectId: number): Promise<ProjectGitHub>;
}

export const projectGitHubSources = definePoint<ProjectGitHubSource>("projectGitHubSources");

/** プロジェクトの連携先（登録がなければ null = ボタンを出さない） */
export async function loadProjectGitHub(projectId: number): Promise<ProjectGitHub | null> {
  return (await projectGitHubSources.items()[0]?.projectGitHub(projectId)) ?? null;
}

/** プロジェクトの連携先（プロジェクトが変わったときだけ聞き直す。詳細の SHA の横のボタンとコミットの右クリックの「GitHub で開く」。失敗は null） */
export function useProjectGitHub(projectId: number): ProjectGitHub | null {
  return useQuery(["projectGitHub", projectId], () => loadProjectGitHub(projectId).catch(() => null), { keepPrevious: true }).data ?? null;
}

/** GitHub のコミットのページ（連携先が GitHub でなければ null） */
export function githubCommitUrl(github: ProjectGitHub | null, hash: string): string | null {
  return github?.repo ? `${githubWebOrigin(github.host ?? GITHUB_DEFAULT_HOST)}/${github.repo}/commit/${hash}` : null;
}
