// GitHub のタブの中身と印（種類の項目は tabKinds.ts）
import { CircleDot, GitPullRequest, Workflow } from "lucide-react";
import type { PanelTab, TabPageProps } from "@/features/panel/ui";
import { useQuery } from "@/foundation/ui/query";
import { ciApi } from "./api/ci";
import { CiRunDetailView } from "./ci/CiRunDetail";
import { CI_GATE_TEXT, GITHUB_GATE_TEXT, GitHubConnectionGate } from "./GitHubConnectionGate";
import { GitHubDetail } from "./GitHubDetail";
import { githubRepoUrl } from "./githubLinks";

type TabOf<K extends PanelTab["kind"]> = Extract<PanelTab, { kind: K }>;

/** PR・Issue のタブの印（状態は読まないので、色は付けない） */
export function GitHubItemLead({ tab }: { tab: TabOf<"githubItem"> }) {
  const Icon = tab.itemKind === "pr" ? GitPullRequest : CircleDot;
  return <Icon size={13} aria-hidden />;
}

/** PR・Issue 1 件の中身。中の別の PR・Issue は、画面の右を切り替えずに行き先（開く範囲）へ渡す */
export function GitHubItemPage({ tab: t }: TabPageProps<TabOf<"githubItem">>) {
  return (
    <GitHubConnectionGate projectId={t.projectId} icon={t.itemKind === "pr" ? GitPullRequest : CircleDot} text={GITHUB_GATE_TEXT}>
      {({ host, repo }) => (
        <GitHubDetail
          key={t.key}
          projectId={t.projectId}
          kind={t.itemKind}
          number={t.number}
          fallbackUrl={`${githubRepoUrl(host, repo)}/${t.itemKind === "pr" ? "pull" : "issues"}/${t.number}`}
        />
      )}
    </GitHubConnectionGate>
  );
}

/** CI の実行 1 件の中身 */
export function CiRunPage({ tab: t }: TabPageProps<TabOf<"ciRun">>) {
  return (
    <GitHubConnectionGate projectId={t.projectId} icon={Workflow} text={CI_GATE_TEXT}>
      {({ repo }) => <CiRunBody tab={t} repo={repo} />}
    </GitHubConnectionGate>
  );
}

function CiRunBody({ tab: t, repo }: { tab: TabOf<"ciRun">; repo: string }) {
  // 既定のブランチ（AI に渡す文に使う）は一覧の応答にしかない。CI の画面と同じ名前で読み、そこで読んだものがあれば使う
  const list = useQuery(["CiTab.list", t.projectId], () => ciApi.ciRuns(t.projectId), { keepPrevious: true, refetchOnOpen: false });
  return (
    <CiRunDetailView
      // 初めに開くジョブは、作ったときに 1 回だけ決まる。ジョブを押し直されたら作り直す
      key={`${t.runId}:${t.jobId ?? ""}:${t.askedAt ?? ""}`}
      projectId={t.projectId}
      repo={repo}
      runId={t.runId}
      jobId={t.jobId ?? null}
      defaultBranch={list.data?.default_branch ?? null}
      onChanged={list.reload}
    />
  );
}
