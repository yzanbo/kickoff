import "./AllGitHubPage.css";
import { GitPullRequest, UserRound, Workflow } from "lucide-react";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { AllViewOwner, AllViewPage, AllViewSection, AllViewSplit } from "@/features/projects/ui";
import { GitHubDetail } from "@/features/github/ui/GitHubDetail";
import { ALL_GITHUB_KIND_LABELS, ALL_GITHUB_KINDS, type AllGitHubKind } from "@/features/github/ui/allGitHubKinds";
import { ALL_GITHUB_FOLD_PLACE, type AllGitHubSelection } from "./allGitHubModel";
import { AllCiDetail, CiSectionBody } from "./AllCiSection";
import { MineSectionBody, ProjectItemsBody } from "./AllGitHubSections";
import { useAllGitHubPage, type AllGitHubPageState } from "./useAllGitHubPage";

/**
 * 全 GitHub（左のサイドバーの「全 GitHub」）: 上で issue・PR・CI を切り替え、左に欄を並べ、右に選んだものの中身（GitHub・CI の画面と同じ部品。AI に渡す・チェックアウト・マージ・レビューもそこで）。
 * issue・PR はいちばん上に「自分に関わるもの」（Kickoff のプロジェクトの連携先の中だけ）、その下にプロジェクトごとの欄をサイドバーと同じ順に（初めは閉じ、開いた欄だけが GitHub に聞く）。
 * CI はプロジェクトの欄だけ。欄の開閉・開いているものはプロジェクトの GitHub・CI の画面とは別に覚える
 */
export function AllGitHubPage() {
  const t = useAllGitHubPage();
  const { kind, layout, selected } = t;
  return (
    <AllViewPage tools={<Segmented size="sm" label="issue・PR・CI の切り替え" value={kind} onChange={t.setKind} options={ALL_GITHUB_KINDS.map((k) => ({ value: k, label: ALL_GITHUB_KIND_LABELS[k] }))} />}>
      <AllViewSplit
        layout={layout}
        caption={kind === "ci" ? "GitHub Actions の実行" : `開いている ${ALL_GITHUB_KIND_LABELS[kind]}`}
        // issue・PR は「自分に関わるもの」の欄が同じ文を出すので、欄のない CI だけ
        empty={t.projects.length === 0 && kind === "ci"}
        detail={<Detail kind={kind} selected={selected} onBack={layout.narrow ? () => t.select(null) : undefined} />}
      >
        <Sections t={t} />
      </AllViewSplit>
    </AllViewPage>
  );
}

/** 欄の並び（「自分に関わるもの」とプロジェクトの欄。CI は「自分に関わるもの」を作らない） */
function Sections({ t }: { t: AllGitHubPageState }) {
  const { kind, projects, selected, select } = t;
  return t.sections.map((s) =>
    s.projectId === null ? (
      kind !== "ci" && (
        <AllViewSection key={s.foldKey} place={ALL_GITHUB_FOLD_PLACE} section={s} icon={UserRound}>
          <MineSectionBody kind={kind} projectIds={projects.map((p) => p.id)} names={t.names} selected={selected} onOpen={select} />
        </AllViewSection>
      )
    ) : (
      <AllViewSection key={s.foldKey} place={ALL_GITHUB_FOLD_PLACE} section={s} label={<AllViewOwner project={{ id: s.projectId, name: s.title }} />}>
        {kind === "ci" ? <CiSectionBody projectId={s.projectId} selected={selected} onOpen={select} /> : <ProjectItemsBody projectId={s.projectId} kind={kind} selected={selected} onOpen={select} />}
      </AllViewSection>
    ),
  );
}

/** 右の中身（選んでいなければ案内） */
function Detail({ kind, selected, onBack }: { kind: AllGitHubKind; selected: AllGitHubSelection | null; onBack?: () => void }) {
  if (selected?.kind === "ci") return <AllCiDetail key={`${selected.projectId}:${selected.runId}`} projectId={selected.projectId} runId={selected.runId} jobId={selected.jobId} onBack={onBack} />;
  if (selected) return <GitHubDetail key={`${selected.projectId}:${selected.kind}:${selected.number}`} projectId={selected.projectId} kind={selected.kind} number={selected.number} onBack={onBack} />;
  if (kind === "ci")
    return (
      <EmptyState icon={Workflow} title="実行を選んでください">
        <p>プロジェクトの欄を開くと、GitHub Actions の実行が並びます。選ぶと、ジョブとステップのログをここに出します。</p>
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
