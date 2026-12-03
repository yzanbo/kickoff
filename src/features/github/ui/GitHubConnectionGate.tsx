import "./GitHubConnectionGate.css";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { GITHUB_DEFAULT_HOST } from "@shared/foundation/codeHost";
import { githubApi } from "@/features/github/ui/api/github";
import { errorText, useQuery } from "@/foundation/ui/query";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";

/** プロジェクトの GitHub の連携先が使えるか（GitHub・CI の画面と新しい issue の確認が読む。使えなければ reason に理由） */
export const useGitHubConnection = (projectId: number) =>
  useQuery(["github.connection", projectId], () => githubApi.githubConnection(projectId), { keepPrevious: true });

/** GitHub の画面の、使えないときの文（見出し・補足）。CI は CI の文 */
export const GITHUB_GATE_TEXT = {
  title: (repo: string) => `${repo} を見られません`,
  note: "使うアカウントと連携先のリポジトリは、プロジェクトの設定の「GitHub」で選べます。",
};
export const CI_GATE_TEXT = {
  title: (repo: string) => `${repo} の CI を見られません`,
  note: "CI は、GitHub と同じアカウント・連携先のリポジトリの GitHub Actions を読みます。プロジェクトの設定の「GitHub」で選べます。",
};

/**
 * GitHub の連携先が使えるときだけ中身を描く（確かめている間は「確認中…」、使えなければ理由と「もう一度確かめる」）。
 * text.title は使えないときの見出し（repo は連携先のリポジトリ。なければ「つながっていません」）、text.note はその下の補足。
 * compact は全 GitHub の画面の欄の中（同じ文を、大きな案内の代わりに欄の中の文で出す）
 */
export function GitHubConnectionGate({
  projectId,
  icon,
  text,
  compact = false,
  children,
}: {
  projectId: number;
  icon: LucideIcon;
  text: typeof GITHUB_GATE_TEXT;
  compact?: boolean;
  children: (conn: { host: string; repo: string }) => ReactNode;
}) {
  const connection = useGitHubConnection(projectId);
  const conn = connection.data;
  const frame = compact ? "github-gate-compact" : "github-tab";
  if (connection.error) return <div className={frame}><ErrorText message={errorText(connection.error)} onRetry={() => void connection.reload()} /></div>;
  if (!conn) return <div className={`${frame} muted small github-tab-loading`}>確認中…</div>;
  if (conn.reason) {
    const title = conn.repo ? text.title(conn.repo) : "GitHub のリポジトリにつながっていません";
    const retry = (
      <button type="button" className="btn" data-size="sm" onClick={connection.reload}>
        もう一度確かめる
      </button>
    );
    if (compact)
      return (
        <div className={frame}>
          <p className="small">{title}</p>
          <p className="muted small">{conn.reason}</p>
          <p className="muted small">{text.note}</p>
          {retry}
        </div>
      );
    return (
      <div className={frame}>
        <EmptyState icon={icon} title={title} actions={retry}>
          <p>{conn.reason}</p>
          <p className="muted small">{text.note}</p>
        </EmptyState>
      </div>
    );
  }
  return children({ host: conn.host ?? GITHUB_DEFAULT_HOST, repo: conn.repo ?? "" });
}
