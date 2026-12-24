import type { DbConnection } from "@shared/database/types";
import { DbFailureDialog } from "@/features/database/ui/connection/DbFailureDialog";
import { DbPrepDialog } from "@/features/database/ui/connection/DbPrepDialog";
import type { DbClientTab } from "@/features/database/ui/dbClientTabs";
import type { DbFailure, DbPrepTarget } from "@/features/database/ui/state/dbClientContext";
import { DbFindPalette } from "./DbFindPalette";

/** DB クライアントの中に開いているダイアログ（1 度に 1 つ。接続を書くものは connection/connectionDialogs が殻に出す） */
export type DbDialog = { kind: "find" } | { kind: "failure"; failure: DbFailure } | { kind: "prep"; target: DbPrepTarget };

/**
 * DB クライアントのダイアログ。閉じるのは、そのダイアログが開いたままのときだけ
 * （失敗の案内から準備を開くときなど、閉じる知らせより先に次のダイアログに替わっても消さない）
 */
export function DbClientDialogs({
  dialog,
  onChange,
  projectId,
  connections,
  findIn,
  activeTab,
  onNote,
}: {
  dialog: DbDialog | null;
  onChange: (next: (current: DbDialog | null) => DbDialog | null) => void;
  projectId: number;
  connections: DbConnection[];
  /** テーブル・列を探す接続 */
  findIn: DbConnection[];
  activeTab: DbClientTab | null;
  onNote: (c: DbConnection) => void;
}) {
  if (!dialog) return null;
  const close = () => onChange((current) => (current === dialog ? null : current));
  // 一覧が取り直されたら（手順ノートを結んだ・準備を確かめたなど）新しい方で
  const latest = (c: DbConnection) => connections.find((x) => x.id === c.id) ?? c;
  switch (dialog.kind) {
    case "find":
      return <DbFindPalette connections={findIn} activeTab={activeTab} onClose={close} />;
    case "failure": {
      const { connection, error, retry } = dialog.failure;
      return (
        <DbFailureDialog
          projectId={projectId}
          connection={latest(connection)}
          error={error}
          onNote={() => onNote(latest(connection))}
          onRetry={retry}
          onPrep={() => onChange(() => ({ kind: "prep", target: { connection, retry } }))}
          onClose={close}
        />
      );
    }
    case "prep":
      return <DbPrepDialog projectId={projectId} connection={latest(dialog.target.connection)} onRetry={dialog.target.retry} onClose={close} />;
  }
}
