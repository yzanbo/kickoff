// タスク詳細の「GitHub」欄の計算: プロジェクトの GitHub 連携先と一致し接続できる場合は Kickoff 内で開き、それ以外は保存 URL を開く
import { normalizeGitHubHost } from "@shared/foundation/codeHost";
import type { GitHubConnection } from "@shared/github/types";
import type { TaskGitHubLink } from "@shared/tasks/githubLinks";

export type GitHubLinkOpenMode = "kickoff" | "url";

/**
 * 紐づけた PR・Issue の開き方を決める。
 * プロジェクトの GitHub 連携が ready でホスト・リポジトリが一致するときだけ Kickoff の GitHub で開き、
 * 別リポジトリ・認証切れ・接続失敗・未取得のときは保存 URL を利用者の設定した開き方で開く
 */
export function githubLinkOpenMode(
  link: Pick<TaskGitHubLink, "host" | "repo">,
  connection: GitHubConnection | null | undefined,
): GitHubLinkOpenMode {
  if (!connection || connection.reason !== null || !connection.host || !connection.repo) return "url";
  if (normalizeGitHubHost(connection.host) !== normalizeGitHubHost(link.host)) return "url";
  if (connection.repo.toLowerCase() !== link.repo.toLowerCase()) return "url";
  return "kickoff";
}
