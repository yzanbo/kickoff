import type { DbConnection } from "@shared/database/types";
import { ConnectionDialog } from "@/features/database/ui/connection/ConnectionDialog";
import { CopyConnectionDialog } from "@/features/database/ui/connection/CopyConnectionDialog";
import { DbPrepDialog } from "@/features/database/ui/connection/DbPrepDialog";
import { ImportConnectionDialog } from "@/features/database/ui/connection/ImportConnectionDialog";
import { useDbConnections } from "@/features/database/ui/state/connectionsStore";
import type { DbPrepTarget } from "@/features/database/ui/state/dbClientContext";

/** 全 DB の画面で開いているダイアログ（1 度に 1 つ。どれも持ち主のプロジェクトの接続。共通の接続は取り込まない） */
export type AllDbDialog =
  | { kind: "add" | "copy" | "import"; projectId: number }
  | { kind: "edit"; projectId: number; connection: DbConnection }
  | { kind: "prep"; projectId: number; target: DbPrepTarget };

/** 全 DB のダイアログ（作る・写す・取り込むのダイアログはツールパネルの DB と同じ。作った・写した・取り込んだ接続は onCreated に渡す） */
export function AllDbDialogs({ dialog, onClose, onCreated }: { dialog: AllDbDialog; onClose: () => void; onCreated: (connection: DbConnection) => void }) {
  switch (dialog.kind) {
    case "add":
      return <ConnectionDialog projectId={dialog.projectId} connection={null} worktree={null} onSaved={onCreated} onClose={onClose} />;
    case "edit":
      return <ConnectionDialog projectId={dialog.projectId} connection={dialog.connection} worktree={null} onClose={onClose} />;
    case "copy":
      return <CopyConnectionDialog projectId={dialog.projectId} onCopied={onCreated} onClose={onClose} />;
    case "import":
      return <ImportConnectionDialog projectId={dialog.projectId} onImported={onCreated} onClose={onClose} />;
    case "prep":
      return <PrepDialog projectId={dialog.projectId} target={dialog.target} onClose={onClose} />;
  }
}

/** 準備のコマンドのダイアログ（確かめたら一覧が取り直されるので、新しい方の接続で） */
function PrepDialog({ projectId, target, onClose }: { projectId: number; target: DbPrepTarget; onClose: () => void }) {
  const latest = useDbConnections(projectId).data?.find((c) => c.id === target.connection.id) ?? target.connection;
  return <DbPrepDialog projectId={projectId} connection={latest} onRetry={target.retry} onClose={onClose} />;
}
