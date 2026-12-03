import { Workflow } from "lucide-react";
import type { CiRun, CiRunList } from "@shared/github/ciTypes";
import type { CiFailingRun } from "@shared/github/types";
import { errorText, useQuery } from "@/foundation/ui/query";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { AllViewNote } from "@/features/projects/ui";
import { ciApi } from "@/features/github/ui/api/ci";
import { githubApi } from "@/features/github/ui/api/github";
import { CI_GATE_TEXT, GitHubConnectionGate, useGitHubConnection } from "@/features/github/ui/GitHubConnectionGate";
import { githubRepoUrl } from "@/features/github/ui/githubLinks";
import { GITHUB_REFRESH_MS, githubRefresh } from "@/features/github/ui/githubRefresh";
import { CiRunDetailView } from "@/features/github/ui/ci/CiRunDetail";
import { CiExternalRow, CiRunRow } from "@/features/github/ui/ci/CiRunRow";
import { CI_PENDING_REFRESH_MS } from "@/features/github/ui/ci/CiTab";
import { hasPending } from "@/features/github/ui/ci/ciView";
import { isSelectedRun, mineFailureText, type AllGitHubSelection } from "./allGitHubModel";
import { SectionBar, SectionItems } from "./AllGitHubSections";

/**
 * 「失敗している実行」の中身: Kickoff のプロジェクトの連携先の、ワークフローとブランチの組ごとの最新の実行が落ちているもの（コアの GET /api/github/failing-runs。
 * プロジェクトごとのアカウントで聞く）。行は CI の画面と同じ行に、どのプロジェクトのものかの札。取り直しは「自分に関わるもの」と同じ（1 分ごと・窓に戻ったとき）に、
 * 見張っているブランチが落ちたと知らせが来たときも。聞けなかったプロジェクトは名前と理由を出し、ほかは出す
 */
export function FailingRunsSectionBody({ projectIds, names, selected, onOpen }: { projectIds: number[]; names: ReadonlyMap<number, string>; selected: AllGitHubSelection | null; onOpen: (s: AllGitHubSelection) => void }) {
  const key = projectIds.join(",");
  const list = useQuery(projectIds.length ? ["allGitHub.failing", key] : null, () => githubApi.githubFailingRuns(projectIds), {
    keepPrevious: true,
    ...githubRefresh(),
    refetchOn: { ci_failed: (e) => projectIds.includes(e.failure.project_id) },
    refetchOnOpen: false,
  });
  const data = list.data;
  if (projectIds.length === 0) return <AllViewNote>プロジェクトがありません。</AllViewNote>;
  return (
    <SectionItems loading={list.loading} loaded={!!data} error={errorText(list.error)} bar={<SectionBar count={data ? `${data.runs.length} 件` : ""} busy={list.loading} onRefresh={() => void list.reload()} />}>
      {data?.failures.map((f) => <ErrorText key={f.project_ids.join(",")} className="all-view-note" message={mineFailureText(f, names)} />)}
      {data && data.runs.length === 0 && <AllViewNote>失敗している GitHub Actions の実行はありません。</AllViewNote>}
      {data?.runs.map((e) => (
        <FailingRunRow key={e.run.url} entry={e} name={names.get(e.project_id) ?? ""} selected={isSelectedRun(selected, e.project_id, e.run.id)} onOpen={onOpen} />
      ))}
    </SectionItems>
  );
}

/** 「失敗している実行」の 1 行（押すと右に実行の中身。見張っているブランチかは分からないので印は付けない） */
function FailingRunRow({ entry, name, selected, onOpen }: { entry: CiFailingRun; name: string; selected: boolean; onOpen: (s: AllGitHubSelection) => void }) {
  const projectId = entry.project_id;
  const open = (run: CiRun) => onOpen({ kind: "ci", projectId, runId: run.id, jobId: null });
  return <CiRunRow run={entry.run} project={{ id: projectId, name }} selected={selected} watched={false} onOpen={open} />;
}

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
    <SectionItems
      loading={list.loading}
      loaded={!!data}
      error={errorText(list.error)}
      bar={<SectionBar link={{ href: `${githubRepoUrl(host, repo)}/actions`, label: repo, tip: "GitHub Actions のページを開く" }} count={data ? `${data.runs.length} 件` : ""} busy={list.loading} onRefresh={() => void list.reload()} />}
    >
      {data && data.external.length > 0 && (
        <section aria-label="外の CI">
          <h3 className="ci-list-heading muted small">外の CI（作業場所・既定のブランチの先頭のコミット）</h3>
          {data.external.map((c) => (
            <CiExternalRow key={`${c.branch}/${c.name}`} check={c} />
          ))}
          <h3 className="ci-list-heading muted small">GitHub Actions</h3>
        </section>
      )}
      {data && data.runs.length === 0 && <AllViewNote>GitHub Actions の実行はまだありません。</AllViewNote>}
      {data?.runs.map((run) => (
        <CiRunRow key={run.id} run={run} selected={isSelectedRun(selected, projectId, run.id)} watched={run.branch !== null && watched.has(run.branch)} onOpen={open} />
      ))}
    </SectionItems>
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
    return message ? <ErrorText message={message} onRetry={() => void connection.reload()} /> : <AllViewNote>読み込み中…</AllViewNote>;
  }
  return <CiRunDetailView key={runId} projectId={projectId} repo={repo} runId={runId} jobId={jobId} defaultBranch={runs.data?.default_branch ?? null} onChanged={() => void runs.reload()} onBack={onBack} />;
}
