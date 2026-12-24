import { DbPrepDialog } from "@/features/database/ui/connection/DbPrepDialog";
import { useDbConnections } from "@/features/database/ui/state/connectionsStore";
import type { DbPrepTarget } from "@/features/database/ui/state/dbClientContext";

/** 全 DB の左の行の右クリックから開く、準備のコマンドのダイアログ（確かめたら一覧が取り直されるので、新しい方の接続で） */
export function AllDbPrepDialog({ projectId, target, onClose }: { projectId: number; target: DbPrepTarget; onClose: () => void }) {
  const latest = useDbConnections(projectId).data?.find((c) => c.id === target.connection.id) ?? target.connection;
  return <DbPrepDialog projectId={projectId} connection={latest} onRetry={target.retry} onClose={onClose} />;
}
