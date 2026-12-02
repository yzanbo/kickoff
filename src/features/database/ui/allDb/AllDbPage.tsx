import "./AllDbPage.css";
import { AllViewPage, AllViewSplit } from "@/features/projects/ui";
import { ConnectionDialog } from "@/features/database/ui/connection/ConnectionDialog";
import { AllDbDetail } from "./AllDbDetail";
import { AllDbSectionFrame } from "./AllDbSections";
import { useAllDbPage } from "./useAllDbPage";

/**
 * 全 DB（左のサイドバーの「全 DB」）: いちばん上に「共通の接続」（どのプロジェクトにも属さない接続。持ち主は共通の見えないプロジェクト。見出しの ＋ で作る）、
 * その下にプロジェクトごとの接続をサイドバーと同じ順に並べ（初めは閉じ、開いた欄だけが読む）、押した接続を右の DB クライアント（右サイドバーの DB と同じ部品）で開く。
 * 作る・直す・消すの窓は右サイドバーの DB と同じ。欄の開閉・開いている接続は右サイドバーとは別に覚える
 */
export function AllDbPage() {
  const t = useAllDbPage();
  const { layout } = t;
  return (
    <AllViewPage>
      <AllViewSplit layout={layout} caption="DB の接続" empty={t.projects.length === 0} detail={<AllDbDetail t={t} onBack={layout.narrow ? () => void t.close() : undefined} />}>
        {t.sections.map((s) => (
          <AllDbSectionFrame key={s.foldKey} t={t} section={s} />
        ))}
      </AllViewSplit>
      {t.adding !== null && <ConnectionDialog projectId={t.adding} connection={null} worktree={null} onSaved={t.onAdded} onClose={t.endAdd} />}
    </AllViewPage>
  );
}
