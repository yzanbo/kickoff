import { ArrowLeft, Database } from "lucide-react";
import { UnsavedSurfaceContext } from "@/foundation/ui/document/unsaved";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { ProjectMark } from "@/features/projects/ui";
import { LazyDatabaseClient } from "@/features/database/ui/client/LazyDatabaseClient";
import { ALL_DB_SURFACE } from "@/features/database/ui/state/allDbLeave";
import { COMMON_CONNECTIONS_TITLE } from "./allDbModel";
import type { AllDbPageState } from "./useAllDbPage";

/**
 * 右の中身: 開いた接続の持ち主の DB クライアント（右サイドバーの DB と同じ部品。そのプロジェクトのものとして開き、開いているタブ・木の開き具合は
 * 右サイドバーとは別に all-<プロジェクト> で覚える。SQLite のファイルはいつも本体で開く）。選んでいなければ案内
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
    <div className="all-db-detail">
      <header className="all-db-detail-head bar">
        {onBack && <IconButton icon={ArrowLeft} label="一覧へ戻る" onClick={onBack} />}
        <span className="all-db-project">
          <ProjectMark project={{ id: s.projectId, name }} /> <span className="all-db-project-name">{name}</span>
        </span>
      </header>
      <div className="all-db-client">
        <UnsavedSurfaceContext value={ALL_DB_SURFACE}>
          <LazyDatabaseClient key={s.projectId} projectId={s.projectId} surface={{ kind: "all", projectId: s.projectId }} worktree={null} />
        </UnsavedSurfaceContext>
      </div>
    </div>
  );
}
