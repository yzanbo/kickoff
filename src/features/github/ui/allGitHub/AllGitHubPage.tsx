import "./AllGitHubPage.css";
import { GitPullRequest, UserRound, Workflow } from "lucide-react";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { ListDetail } from "@/foundation/ui/kit/layout/ListDetail";
import { ListHideButton } from "@/foundation/ui/kit/ListRail";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { WindowHeaderContent } from "@/foundation/ui/shell/WindowHeaderContent";
import { ProjectMark } from "@/features/projects/ui";
import { GitHubDetail } from "@/features/github/ui/GitHubDetail";
import { ALL_GITHUB_KIND_LABELS, ALL_GITHUB_KINDS, type AllGitHubKind } from "@/features/github/ui/allGitHubKinds";
import type { AllGitHubSelection } from "./allGitHubModel";
import { AllCiDetail, CiSectionBody } from "./AllCiSection";
import { AllGitHubSectionFrame, MineSectionBody, ProjectItemsBody } from "./AllGitHubSections";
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
    <div className="page page-wide page-board all-github-page">
      <header className="page-header project-header">
        <WindowHeaderContent>
          <div className="project-title-row">
            <h1 className="all-github-title">
              <GitPullRequest size={16} aria-hidden /> 全 GitHub
            </h1>
            <Segmented size="sm" label="issue・PR・CI の切り替え" value={kind} onChange={t.setKind} options={ALL_GITHUB_KINDS.map((k) => ({ value: k, label: ALL_GITHUB_KIND_LABELS[k] }))} />
          </div>
        </WindowHeaderContent>
      </header>
      <div className="all-github-body">
        <ListDetail
          state={layout}
          className="all-github-frame"
          listLabel="欄の並びを表示"
          list={<SectionList t={t} />}
          detail={<Detail kind={kind} selected={selected} onBack={layout.narrow ? () => t.select(null) : undefined} />}
        />
      </div>
    </div>
  );
}

/** 左の欄の並び（いちばん上に隠すボタン。欄だけを流す） */
function SectionList({ t }: { t: AllGitHubPageState }) {
  const { kind, projects, selected, select } = t;
  return (
    <>
      <div className="all-github-list-head small">
        <span className="muted">{kind === "ci" ? "GitHub Actions の実行" : `開いている ${ALL_GITHUB_KIND_LABELS[kind]}`}</span>
        <span className="spacer" />
        {!t.layout.narrow && <ListHideButton size={13} label="欄の並びを隠す" onHide={t.layout.hide} />}
      </div>
      <div className="all-github-sections">
        {/* issue・PR は「自分に関わるもの」の欄が同じ文を出すので、欄のない CI だけ */}
        {projects.length === 0 && kind === "ci" && <p className="muted small all-github-note">プロジェクトがありません。</p>}
        {t.sections.map((s) =>
          s.projectId === null ? (
            kind !== "ci" && (
              <AllGitHubSectionFrame key={s.foldKey} section={s} icon={UserRound} label={s.title}>
                <MineSectionBody kind={kind} projectIds={projects.map((p) => p.id)} names={t.names} selected={selected} onOpen={select} />
              </AllGitHubSectionFrame>
            )
          ) : (
            <AllGitHubSectionFrame
              key={s.foldKey}
              section={s}
              label={
                <span className="all-github-project">
                  <ProjectMark project={{ id: s.projectId, name: s.title }} /> <span className="all-github-project-name">{s.title}</span>
                </span>
              }
            >
              {kind === "ci" ? <CiSectionBody projectId={s.projectId} selected={selected} onOpen={select} /> : <ProjectItemsBody projectId={s.projectId} kind={kind} selected={selected} onOpen={select} />}
            </AllGitHubSectionFrame>
          ),
        )}
      </div>
    </>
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
        いちばん上の「自分に関わるもの」は、Kickoff のプロジェクトの連携先の中で、レビュー依頼・担当・自分が作った・メンションのある開いているものです。プロジェクトの欄は、開くと一覧が並びます。選ぶと、本文と会話をここに出します。
      </p>
    </EmptyState>
  );
}
