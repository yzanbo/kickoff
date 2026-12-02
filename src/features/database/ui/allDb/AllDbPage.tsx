import "./AllDbPage.css";
import { Database } from "lucide-react";
import { ListDetail } from "@/foundation/ui/kit/layout/ListDetail";
import { ListHideButton } from "@/foundation/ui/kit/ListRail";
import { WindowHeaderContent } from "@/foundation/ui/shell/WindowHeaderContent";
import { ConnectionDialog } from "@/features/database/ui/connection/ConnectionDialog";
import { AllDbDetail } from "./AllDbDetail";
import { AllDbSectionFrame } from "./AllDbSections";
import { useAllDbPage, type AllDbPageState } from "./useAllDbPage";

/**
 * 全 DB（左のサイドバーの「全 DB」）: いちばん上に「共通の接続」（どのプロジェクトにも属さない接続。持ち主は共通の見えないプロジェクト。見出しの ＋ で作る）、
 * その下にプロジェクトごとの接続をサイドバーと同じ順に並べ（初めは閉じ、開いた欄だけが読む）、押した接続を右の DB クライアント（右サイドバーの DB と同じ部品）で開く。
 * 作る・直す・消すの窓は右サイドバーの DB と同じ。欄の開閉・開いている接続は右サイドバーとは別に覚える
 */
export function AllDbPage() {
  const t = useAllDbPage();
  const { layout } = t;
  return (
    <div className="page page-wide page-board all-db-page">
      <header className="page-header project-header">
        <WindowHeaderContent>
          <div className="project-title-row">
            <h1 className="all-db-title">
              <Database size={16} aria-hidden /> 全 DB
            </h1>
          </div>
        </WindowHeaderContent>
      </header>
      <div className="all-db-body">
        <ListDetail state={layout} className="all-db-frame" listLabel="欄の並びを表示" list={<SectionList t={t} />} detail={<AllDbDetail t={t} onBack={layout.narrow ? () => void t.close() : undefined} />} />
      </div>
      {t.adding !== null && <ConnectionDialog projectId={t.adding} connection={null} worktree={null} onSaved={t.onAdded} onClose={t.endAdd} />}
    </div>
  );
}

/** 左の欄の並び（いちばん上に隠すボタン。欄だけを流す） */
function SectionList({ t }: { t: AllDbPageState }) {
  return (
    <>
      <div className="all-db-list-head small">
        <span className="muted">DB の接続</span>
        <span className="spacer" />
        {!t.layout.narrow && <ListHideButton size={13} label="欄の並びを隠す" onHide={t.layout.hide} />}
      </div>
      <div className="all-db-sections">
        {t.sections.map((s) => (
          <AllDbSectionFrame key={s.foldKey} t={t} section={s} />
        ))}
        {t.projects.length === 0 && <p className="muted small all-db-note">プロジェクトがありません。</p>}
      </div>
    </>
  );
}
