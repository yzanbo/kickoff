import "./AllChangesPage.css";
import { FileDiff } from "lucide-react";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { RefreshButton } from "@/foundation/ui/kit/IconButton";
import { ListDetail } from "@/foundation/ui/kit/layout/ListDetail";
import { ListHideButton } from "@/foundation/ui/kit/ListRail";
import { WindowHeaderContent } from "@/foundation/ui/shell/WindowHeaderContent";
import { AllChangesDetail } from "./AllChangesDetail";
import { ProjectSection, QuietProjects } from "./AllChangesSections";
import { useAllChangesPage, type AllChangesPageState } from "./useAllChangesPage";

/**
 * 全変更（左のサイドバーの「全変更」）: どのプロジェクト・作業場所（本体・ワークツリー）に、コミットしていない変更・プッシュしていないコミット・
 * このブランチにしかないコミットが残っているかを見つける画面。左にプロジェクトの欄をサイドバーと同じ順に並べ（数は初めに全部のプロジェクトを数える）、
 * 何もない作業場所・何もないプロジェクトは畳む。行を押すと右にその作業場所の変更（右サイドバーの「変更」と同じ部品）。欄の開閉・開いているものは右サイドバーとは別に覚える
 */
export function AllChangesPage() {
  const t = useAllChangesPage();
  const { layout } = t;
  return (
    <div className="page page-wide page-board all-changes-page">
      <header className="page-header project-header">
        <WindowHeaderContent>
          <div className="project-title-row">
            <h1 className="all-changes-title">
              <FileDiff size={16} aria-hidden /> 全変更
            </h1>
            <span className="spacer" />
            <RefreshButton label="数え直す" busy={t.refreshing} onClick={t.refresh} />
          </div>
        </WindowHeaderContent>
      </header>
      <div className="all-changes-body">
        <ListDetail
          state={layout}
          className="all-changes-frame"
          listLabel="欄の並びを表示"
          list={<SectionList t={t} />}
          detail={<AllChangesDetail t={t} onBack={layout.narrow ? () => t.select(null) : undefined} />}
        />
      </div>
    </div>
  );
}

/** 左の欄の並び（いちばん上に、残っている作業場所の数と隠すボタン。欄だけを流す） */
function SectionList({ t }: { t: AllChangesPageState }) {
  return (
    <>
      <div className="all-changes-list-head small">
        <span className="muted">{!t.counted ? "数えています…" : t.leftCount > 0 ? `${t.leftCount} か所に残っています` : "どこにも残っていません"}</span>
        <span className="spacer" />
        {!t.layout.narrow && <ListHideButton size={13} label="欄の並びを隠す" onHide={t.layout.hide} />}
      </div>
      <ErrorText className="all-changes-note" message={t.error ?? undefined} onRetry={t.refresh} />
      <div className="all-changes-sections">
        {t.shown.map((s) => (
          <ProjectSection key={s.projectId} t={t} section={s} />
        ))}
        <QuietProjects t={t} sections={t.quiet} />
        {t.projects.length === 0 && <p className="muted small all-changes-note">プロジェクトがありません。</p>}
      </div>
    </>
  );
}
