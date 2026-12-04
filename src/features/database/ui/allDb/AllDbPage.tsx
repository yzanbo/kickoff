import "./AllDbPage.css";
import { AllViewPage, AllViewSplit } from "@/features/projects/ui";
import { ConnectionMenu } from "@/features/database/ui/connection/ConnectionMenu";
import { AllDbDetail } from "./AllDbDetail";
import { AllDbDialogs } from "./AllDbDialogs";
import { AllDbSectionFrame } from "./AllDbSections";
import { useAllDbPage } from "./useAllDbPage";

/**
 * 全 DB（左のサイドバーの「全 DB」）: いちばん上に「共通の接続」（どのプロジェクトにも属さない接続。持ち主は共通の見えないプロジェクト）、
 * その下にプロジェクトごとの接続をサイドバーと同じ順に並べ（初めは閉じ、開いた欄だけが読む）、押した接続を右の DB クライアント（ツールパネルの DB と同じ部品）で開く。
 * 右の DB クライアントの左は選んだ接続の中身だけにし、接続を足す・写す・取り込むは欄の見出し、接続のメニューは行の右クリックに置く（同じ接続を 2 か所に並べない）。
 * 作る・直す・消すのダイアログはツールパネルの DB と同じ。欄の開閉・開いている接続はツールパネルとは別に覚える
 */
export function AllDbPage() {
  const t = useAllDbPage();
  const { layout, dialog, menu } = t;
  return (
    <AllViewPage>
      <AllViewSplit layout={layout} caption="DB の接続" empty={t.projects.length === 0} detail={<AllDbDetail t={t} onBack={layout.narrow ? () => void t.close() : undefined} />}>
        {t.sections.map((s) => (
          <AllDbSectionFrame key={s.foldKey} t={t} section={s} />
        ))}
      </AllViewSplit>
      {dialog && <AllDbDialogs dialog={dialog} onClose={() => t.endDialog(dialog)} onCreated={t.onCreated} />}
      {menu.menu && <ConnectionMenu at={menu.menu.at} connection={menu.menu.value.connection} actions={t.menuActions(menu.menu.value.projectId)} onClose={menu.close} />}
    </AllViewPage>
  );
}
