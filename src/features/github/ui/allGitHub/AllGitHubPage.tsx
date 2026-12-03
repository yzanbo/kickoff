import "./AllGitHubPage.css";
import { CircleX, GitPullRequest, UserRound, Workflow } from "lucide-react";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { AllViewOwner, AllViewPage, AllViewSection, AllViewSplit } from "@/features/projects/ui";
import { GitHubDetail } from "@/features/github/ui/GitHubDetail";
import { ALL_GITHUB_KIND_LABELS, ALL_GITHUB_KINDS, type AllGitHubKind } from "@/features/github/ui/allGitHubKinds";
import { ALL_GITHUB_FOLD_PLACE, type AllGitHubSelection } from "./allGitHubModel";
import { AllCiDetail, CiSectionBody, FailingRunsSectionBody } from "./AllCiSection";
import { MineSectionBody, ProjectItemsBody } from "./AllGitHubSections";
import { openAllGitHubItem } from "./openAllGitHubItem";
import { useAllGitHubPage, type AllGitHubPageState } from "./useAllGitHubPage";

/**
 * 全 GitHub（左のサイドバーの「全 GitHub」）: 上で issue・PR・CI を切り替え、左に欄を並べ、右に選んだものの中身（GitHub・CI の画面と同じ部品。AI に渡す・チェックアウト・マージ・レビューもそこで）。
 * いちばん上に issue・PR は「自分に関わるもの」、CI は「失敗している実行」（どちらも Kickoff のプロジェクトの連携先の中だけ）、その下にプロジェクトごとの欄を
 * サイドバーと同じ順に（初めは閉じ、開いた欄だけが GitHub に聞く）。欄の開閉・開いているものはプロジェクトの GitHub・CI の画面とは別に覚える
 */
export function AllGitHubPage() {
  const t = useAllGitHubPage();
  const { kind, layout, selected } = t;
  return (
    <AllViewPage tools={<Segmented size="sm" label="issue・PR・CI の切り替え" value={kind} onChange={t.setKind} options={ALL_GITHUB_KINDS.map((k) => ({ value: k, label: ALL_GITHUB_KIND_LABELS[k] }))} />}>
      <AllViewSplit
        layout={layout}
        caption={kind === "ci" ? "GitHub Actions の実行" : `開いている ${ALL_GITHUB_KIND_LABELS[kind]}`}
        // プロジェクトがなければ、いちばん上の欄が同じ文を出す
        empty={false}
        detail={<Detail kind={kind} selected={selected} onBack={layout.narrow ? () => t.select(null) : undefined} />}
      >
        <Sections t={t} />
      </AllViewSplit>
    </AllViewPage>
  );
}

/** 欄の並び（いちばん上の欄 = issue・PR は「自分に関わるもの」・CI は「失敗している実行」と、プロジェクトの欄） */
function Sections({ t }: { t: AllGitHubPageState }) {
  const { kind, projects, selected, select } = t;
  const projectIds = projects.map((p) => p.id);
  return t.sections.map((s) =>
    s.projectId === null ? (
      <AllViewSection key={s.foldKey} place={ALL_GITHUB_FOLD_PLACE} section={s} icon={kind === "ci" ? CircleX : UserRound}>
        {kind === "ci" ? (
          <FailingRunsSectionBody projectIds={projectIds} names={t.names} selected={selected} onOpen={select} />
        ) : (
          <MineSectionBody kind={kind} projectIds={projectIds} names={t.names} selected={selected} onOpen={select} />
        )}
      </AllViewSection>
    ) : (
      <AllViewSection key={s.foldKey} place={ALL_GITHUB_FOLD_PLACE} section={s} label={<AllViewOwner project={{ id: s.projectId, name: s.title }} />}>
        {kind === "ci" ? <CiSectionBody projectId={s.projectId} selected={selected} onOpen={select} /> : <ProjectItemsBody projectId={s.projectId} kind={kind} selected={selected} onOpen={select} />}
      </AllViewSection>
    ),
  );
}

/** 右の中身（選んでいなければ案内）。issue・PR の中のこのリポジトリの #番号・結び付いた PR は、画面を移らず全 GitHub の右で開く（openAllGitHubItem） */
function Detail({ kind, selected, onBack }: { kind: AllGitHubKind; selected: AllGitHubSelection | null; onBack?: () => void }) {
  if (selected?.kind === "ci") return <AllCiDetail key={`${selected.projectId}:${selected.runId}`} projectId={selected.projectId} runId={selected.runId} jobId={selected.jobId} onBack={onBack} />;
  if (selected) {
    const projectId = selected.projectId;
    return (
      <GitHubDetail key={`${projectId}:${selected.kind}:${selected.number}`} projectId={projectId} kind={selected.kind} number={selected.number} onSelectItem={(ref) => openAllGitHubItem(projectId, ref)} onBack={onBack} />
    );
  }
  if (kind === "ci")
    return (
      <EmptyState icon={Workflow} title="実行を選んでください">
        <p>
          いちばん上の「失敗している実行」は、Kickoff のプロジェクトの連携先の中で、ワークフローとブランチの組ごとのいちばん新しい実行が落ちているものです。プロジェクトの欄は、開くと
          GitHub Actions の実行が並びます。選ぶと、ジョブとステップのログをここに出します。
        </p>
      </EmptyState>
    );
  return (
    <EmptyState icon={GitPullRequest} title="issue・PR を選んでください">
      <p>
        いちばん上の「自分に関わるもの」は、Kickoff のプロジェクトの連携先の中で、レビュー依頼・担当・自分が作った・メンションのある開いているものです（行の札が自分の役割）。プロジェクトの欄は、開くと一覧が並びます。選ぶと、本文と会話をここに出します。
      </p>
    </EmptyState>
  );
}
