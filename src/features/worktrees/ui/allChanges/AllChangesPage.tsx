import "./AllChangesPage.css";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { RefreshButton } from "@/foundation/ui/kit/IconButton";
import { AllViewPage, AllViewSplit } from "@/features/projects/ui";
import { AllChangesDetail } from "./AllChangesDetail";
import { ProjectSection, QuietProjects } from "./AllChangesSections";
import { useAllChangesPage } from "./useAllChangesPage";

/**
 * 全変更（左のサイドバーの「全変更」）: どのプロジェクト・作業場所（本体・ワークツリー）に、コミットしていない変更・プッシュしていないコミット・
 * このブランチにしかないコミットが残っているかを見つける画面。左にプロジェクトの欄をサイドバーと同じ順に並べ（数は初めに全部のプロジェクトを数える）、
 * 何もない作業場所・何もないプロジェクトは畳む。行を押すと右にその作業場所の変更（右サイドバーの「変更」と同じ部品）。欄の開閉・開いているものは右サイドバーとは別に覚える
 */
export function AllChangesPage() {
  const t = useAllChangesPage();
  const { layout } = t;
  return (
    <AllViewPage
      tools={
        <>
          <span className="spacer" />
          <RefreshButton label="数え直す" busy={t.refreshing} onClick={t.refresh} />
        </>
      }
    >
      <AllViewSplit
        layout={layout}
        // 何か残っている作業場所の数（数え終えるまでは数えている途中だと出す）
        caption={!t.counted ? "数えています…" : t.leftCount > 0 ? `${t.leftCount} か所に残っています` : "どこにも残っていません"}
        notice={<ErrorText className="all-view-note" message={t.error ?? undefined} onRetry={t.refresh} />}
        empty={t.projects.length === 0}
        detail={<AllChangesDetail t={t} onBack={layout.narrow ? () => t.select(null) : undefined} />}
      >
        {t.shown.map((s) => (
          <ProjectSection key={s.projectId} t={t} section={s} />
        ))}
        <QuietProjects t={t} sections={t.quiet} />
      </AllViewSplit>
    </AllViewPage>
  );
}
