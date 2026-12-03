import { Database } from "lucide-react";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { AllViewDetail } from "@/features/projects/ui";
import { LazyDatabaseClient } from "@/features/database/ui/client/LazyDatabaseClient";
import { COMMON_CONNECTIONS_TITLE } from "@/features/database/ui/dbFormat";
import type { AllDbPageState } from "./useAllDbPage";

/**
 * 右の中身: 開いた接続の持ち主の DB クライアント（右サイドバーの DB と同じ部品。そのプロジェクトのものとして開き、開いているタブ・木の開き具合は
 * 右サイドバーとは別に all-<プロジェクト> で覚える。SQLite のファイルはいつも本体で開く）。保存していない表の変更は画面の書きかけの置き場所に出る
 * （表の項目の unsavedSurface）。選んでいなければ案内
 */
export function AllDbDetail({ t, onBack }: { t: AllDbPageState; onBack?: () => void }) {
  const s = t.selected;
  if (!s) {
    return (
      <EmptyState icon={Database} title="接続を選んでください">
        <p>
          いちばん上の「共通の接続」は、どのプロジェクトにも属さない接続です（見出しの ＋ から作れます。チャットの AI で使えるのは共通のチャットの AI だけ）。プロジェクトの欄は、開くと接続が並びます。選ぶと、その接続の DB クライアントをここに出します。
        </p>
      </EmptyState>
    );
  }
  const common = s.projectId === t.common?.id;
  const name = common ? COMMON_CONNECTIONS_TITLE : (t.projectOf(s.projectId)?.name ?? "");
  return (
    <AllViewDetail owner={{ id: s.projectId, name }} onBack={onBack}>
      <div className="all-db-client">
        <LazyDatabaseClient key={s.projectId} projectId={s.projectId} surface={{ kind: "all", projectId: s.projectId }} worktree={null} />
      </div>
    </AllViewDetail>
  );
}
