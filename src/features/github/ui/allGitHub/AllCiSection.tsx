import { Workflow } from "lucide-react";
import type { CiRun, CiRunList } from "@shared/github/ciTypes";
import { errorText, useQuery } from "@/foundation/ui/query";
import { cx } from "@/foundation/ui/lib/cx";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { ciApi } from "@/features/github/ui/api/ci";
import { CI_GATE_TEXT, GitHubConnectionGate, useGitHubConnection } from "@/features/github/ui/GitHubConnectionGate";
import { githubRepoUrl } from "@/features/github/ui/githubLinks";
import { GITHUB_REFRESH_MS, githubRefresh } from "@/features/github/ui/githubRefresh";
import { CiRunDetailView } from "@/features/github/ui/ci/CiRunDetail";
import { CiExternalRow, CiRunRow } from "@/features/github/ui/ci/CiRunRow";
import { CI_PENDING_REFRESH_MS } from "@/features/github/ui/ci/CiTab";
import { hasPending } from "@/features/github/ui/ci/ciView";
import { isSelectedRun, type AllGitHubSelection } from "./allGitHubModel";
import { SectionBar } from "./AllGitHubSections";

/** プロジェクトの欄の中身（CI）: 連携先が使えなければ CI の画面と同じ文で理由、使えれば GitHub Actions の実行の一覧（CI の画面と同じ行） */
export function CiSectionBody({ projectId, selected, onOpen }: { projectId: number; selected: AllGitHubSelection | null; onOpen: (s: AllGitHubSelection) => void }) {
  return (
    <GitHubConnectionGate projectId={projectId} icon={Workflow} text={CI_GATE_TEXT} compact>
      {({ host, repo }) => <CiRuns projectId={projectId} host={host} repo={repo} selected={selected} onOpen={onOpen} />}
    </GitHubConnectionGate>
  );
}

/** 実行の一覧（新しい 50 件と外の CI。取り直し方は CI の画面と同じ = 動いている実行がある間は短く、落ちたと知らせが来たら取り直す） */
function CiRuns({ projectId, host, repo, selected, onOpen }: { projectId: number; host: string; repo: string; selected: AllGitHubSelection | null; onOpen: (s: AllGitHubSelection) => void }) {
  const list = useQuery(["allGitHub.ci", projectId], () => ciApi.ciRuns(projectId), {
    keepPrevious: true,
    ...githubRefresh<CiRunList>((d) => (hasPending(d) ? CI_PENDING_REFRESH_MS : GITHUB_REFRESH_MS)),
    refetchOn: { ci_failed: (e) => e.failure.project_id === projectId },
    refetchOnOpen: false,
  });
  const data = list.data;
  const watched = new Set([...(data?.workplace_branches ?? []), ...(data?.default_branch ? [data.default_branch] : [])]);
  const open = (run: CiRun) => onOpen({ kind: "ci", projectId, runId: run.id, jobId: null });
  return (
    <div className={cx("all-github-items", list.loading && data && "stale")} aria-busy={list.loading || undefined}>
      <SectionBar
        link={{ href: `${githubRepoUrl(host, repo)}/actions`, label: repo, tip: "GitHub Actions のページを開く" }}
        count={data ? `${data.runs.length} 件` : ""}
        busy={list.loading}
        onRefresh={() => void list.reload()}
      />
      <ErrorText className="all-github-note" message={errorText(list.error)} />
      {!data && !list.error && <p className="muted small all-github-note">読み込み中…</p>}
      {data && data.external.length > 0 && (
        <section aria-label="外の CI">
          <h3 className="ci-list-heading muted small">外の CI（作業場所・既定のブランチの先頭のコミット）</h3>
          {data.external.map((c) => (
            <CiExternalRow key={`${c.branch}/${c.name}`} check={c} />
          ))}
          <h3 className="ci-list-heading muted small">GitHub Actions</h3>
        </section>
      )}
      {data && data.runs.length === 0 && <p className="muted small all-github-note">GitHub Actions の実行はまだありません。</p>}
      {data?.runs.map((run) => (
        <CiRunRow key={run.id} run={run} selected={isSelectedRun(selected, projectId, run.id)} watched={run.branch !== null && watched.has(run.branch)} onOpen={open} />
      ))}
    </div>
  );
}

/**
 * 右の中身（CI）: CI の画面と同じ実行の中身。連携先のリポジトリ（「AI に渡す」の結び付け）と既定のブランチ（「（ブランチ名）で直す」を本体にするか）は
 * 欄が閉じていても分かるよう、ここで聞く
 */
export function AllCiDetail({ projectId, runId, jobId, onBack }: { projectId: number; runId: number; jobId: number | null; onBack?: () => void }) {
  const connection = useGitHubConnection(projectId);
  const runs = useQuery(["allGitHub.ciDefaultBranch", projectId], () => ciApi.ciRuns(projectId));
  const repo = connection.data?.repo;
  if (!repo) {
    const message = errorText(connection.error) ?? connection.data?.reason ?? undefined;
    return message ? <ErrorText message={message} onRetry={() => void connection.reload()} /> : <p className="muted small all-github-note">読み込み中…</p>;
  }
  return <CiRunDetailView key={runId} projectId={projectId} repo={repo} runId={runId} jobId={jobId} defaultBranch={runs.data?.default_branch ?? null} onChanged={() => void runs.reload()} onBack={onBack} />;
}
