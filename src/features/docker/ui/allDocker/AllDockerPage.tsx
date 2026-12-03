import "./AllDockerPage.css";
import { Archive, Laptop } from "lucide-react";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { RefreshButton } from "@/foundation/ui/kit/IconButton";
import { AllViewOwner, AllViewPage, AllViewSection, AllViewSplit } from "@/features/projects/ui";
import { AllDockerDetail } from "./AllDockerDetail";
import { OutsideTag } from "./AllDockerOutsideRow";
import { MacSectionBody, OutsideSectionBody, ProjectSectionBody, RestSectionBody } from "./AllDockerSections";
import { ALL_DOCKER_FOLD_PLACE, projectCountText, sumCounts } from "./allDockerModel";
import { useAllDockerPage, type AllDockerPageState } from "./useAllDockerPage";

/**
 * 全 Docker（左のサイドバーの「全 Docker」）: 左に欄を並べ、右に開いたログ（右サイドバーの Docker のログの画面と同じ部品）。
 * いちばん上に Mac 全体（エンジン・動いている数・Mac に出しているポート）、その下にどのプロジェクトにも入らないコンテナ（Kickoff の外。点線の枠と別の地）、
 * その下にプロジェクトごとの compose をサイドバーと同じ順に（初めは閉じ、開いた欄だけが compose を聞く）。いちばん下にアーカイブしたプロジェクトと共通の compose を
 * プロジェクトごとの小見出しで（コンテナのあるものだけ。初めは閉じる）。欄の開閉と 2 欄の幅は右サイドバーの Docker とは別に覚える
 */
export function AllDockerPage() {
  const t = useAllDockerPage();
  const { layout } = t;
  return (
    <AllViewPage
      tools={
        <>
          <span className="spacer" />
          <RefreshButton label="取り直す（compose の設定も読み直す）" busy={t.refreshing} onClick={() => void t.refresh()} />
        </>
      }
    >
      <AllViewSplit
        layout={layout}
        caption="コンテナとポート"
        notice={<ErrorText className="all-view-note" message={t.error ?? ""} />}
        empty={t.projects.length === 0}
        detail={<AllDockerDetail logs={t.logs} outside={t.overview?.outside ?? null} commonId={t.commonId} onClose={t.closeLogs} />}
      >
        <Sections t={t} />
      </AllViewSplit>
    </AllViewPage>
  );
}

/** 欄の並び（Mac 全体・Kickoff の外・プロジェクト・アーカイブと共通。プロジェクトといちばん下の見出しには動いている数） */
function Sections({ t }: { t: AllDockerPageState }) {
  const counts = new Map((t.overview?.projects ?? []).map((c) => [c.project_id, c]));
  return t.sections.map((s) => {
    if (s.kind === "rest") {
      const count = projectCountText(sumCounts(s.projects.map((p) => p.id), t.overview?.projects ?? []));
      return (
        <AllViewSection key={s.foldKey} place={ALL_DOCKER_FOLD_PLACE} section={s} icon={Archive} actions={count ? <span className="muted small">{count}</span> : undefined}>
          <RestSectionBody t={t} projects={s.projects} counts={counts} />
        </AllViewSection>
      );
    }
    if (s.kind === "mac")
      return (
        <AllViewSection key={s.foldKey} place={ALL_DOCKER_FOLD_PLACE} section={s} icon={Laptop}>
          <MacSectionBody t={t} />
        </AllViewSection>
      );
    if (s.kind === "outside")
      return (
        <AllViewSection
          key={s.foldKey}
          place={ALL_DOCKER_FOLD_PLACE}
          section={s}
          className="all-docker-outside-section"
          label={
            <span className="all-docker-outside-title">
              {s.title} <OutsideTag />
            </span>
          }
          actions={t.overview?.engine === "ok" ? <span className="muted small">{t.overview.outside.length} 個</span> : undefined}
        >
          <OutsideSectionBody t={t} />
        </AllViewSection>
      );
    const count = projectCountText(counts.get(s.projectId));
    return (
      <AllViewSection
        key={s.foldKey}
        place={ALL_DOCKER_FOLD_PLACE}
        section={s}
        label={<AllViewOwner project={{ id: s.projectId, name: s.title }} />}
        actions={count ? <span className="muted small">{count}</span> : undefined}
      >
        <ProjectSectionBody projectId={s.projectId} refreshNonce={t.refreshNonce} onLogs={(compose, chips) => t.openComposeLogs(s.projectId, compose, chips)} />
      </AllViewSection>
    );
  });
}
