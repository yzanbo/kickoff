import "./AllDockerPage.css";
import { Container, Laptop } from "lucide-react";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { RefreshButton } from "@/foundation/ui/kit/IconButton";
import { ListDetail } from "@/foundation/ui/kit/layout/ListDetail";
import { ListHideButton } from "@/foundation/ui/kit/ListRail";
import { WindowHeaderContent } from "@/foundation/ui/shell/WindowHeaderContent";
import { ProjectMark } from "@/features/projects/ui";
import { AllDockerDetail } from "./AllDockerDetail";
import { OutsideTag } from "./AllDockerOutsideRow";
import { AllDockerSectionFrame, MacSectionBody, OutsideSectionBody, ProjectSectionBody } from "./AllDockerSections";
import { projectCountText } from "./allDockerModel";
import { useAllDockerPage, type AllDockerPageState } from "./useAllDockerPage";

/**
 * 全 Docker（左のサイドバーの「全 Docker」）: 左に欄を並べ、右に開いたログ（右サイドバーの Docker のログの画面と同じ部品）。
 * いちばん上に Mac 全体（エンジン・動いている数・Mac に出しているポート）、その下にどのプロジェクトにも入らないコンテナ（Kickoff の外。点線の枠と別の地）、
 * その下にプロジェクトごとの compose をサイドバーと同じ順に（初めは閉じ、開いた欄だけが compose を聞く）。欄の開閉と 2 欄の幅は右サイドバーの Docker とは別に覚える
 */
export function AllDockerPage() {
  const t = useAllDockerPage();
  const { layout } = t;
  return (
    <div className="page page-wide page-board all-docker-page">
      <header className="page-header project-header">
        <WindowHeaderContent>
          <div className="project-title-row">
            <h1 className="all-docker-title">
              <Container size={16} aria-hidden /> 全 Docker
            </h1>
            <span className="spacer" />
            <RefreshButton label="取り直す（compose の設定も読み直す）" busy={t.refreshing} onClick={() => void t.refresh()} />
          </div>
        </WindowHeaderContent>
      </header>
      <div className="all-docker-body">
        <ListDetail
          state={layout}
          className="all-docker-frame"
          listLabel="欄の並びを表示"
          list={<SectionList t={t} />}
          detail={<AllDockerDetail logs={t.logs} outside={t.overview?.outside ?? null} onClose={t.closeLogs} />}
        />
      </div>
    </div>
  );
}

/** 左の欄の並び（いちばん上に隠すボタン。欄だけを流す） */
function SectionList({ t }: { t: AllDockerPageState }) {
  const counts = new Map((t.overview?.projects ?? []).map((c) => [c.project_id, c]));
  return (
    <>
      <div className="all-docker-list-head small">
        <span className="muted">コンテナとポート</span>
        <span className="spacer" />
        {!t.layout.narrow && <ListHideButton size={13} label="欄の並びを隠す" onHide={t.layout.hide} />}
      </div>
      <ErrorText className="all-docker-note" message={t.error ?? ""} />
      <div className="all-docker-sections">
        {t.sections.map((s) => {
          if (s.kind === "mac")
            return (
              <AllDockerSectionFrame key={s.foldKey} section={s} icon={Laptop} label={s.title}>
                <MacSectionBody t={t} />
              </AllDockerSectionFrame>
            );
          if (s.kind === "outside")
            return (
              <AllDockerSectionFrame
                key={s.foldKey}
                section={s}
                label={
                  <span className="all-docker-outside-title">
                    {s.title} <OutsideTag />
                  </span>
                }
                actions={t.overview?.engine === "ok" ? <span className="muted small">{t.overview.outside.length} 個</span> : undefined}
              >
                <OutsideSectionBody t={t} />
              </AllDockerSectionFrame>
            );
          const count = projectCountText(counts.get(s.projectId));
          return (
            <AllDockerSectionFrame
              key={s.foldKey}
              section={s}
              label={
                <span className="all-docker-project">
                  <ProjectMark project={{ id: s.projectId, name: s.title }} /> <span className="all-docker-project-name">{s.title}</span>
                </span>
              }
              actions={count ? <span className="muted small">{count}</span> : undefined}
            >
              <ProjectSectionBody projectId={s.projectId} refreshNonce={t.refreshNonce} onLogs={(compose, chips) => t.openComposeLogs(s.projectId, compose, chips)} />
            </AllDockerSectionFrame>
          );
        })}
        {t.projects.length === 0 && <p className="muted small all-docker-note">プロジェクトがありません。</p>}
      </div>
    </>
  );
}
