import { isAiVisible } from "@shared/database/aiVisibility";
import type { DbConnection } from "@shared/database/types";
import { cx } from "@/foundation/ui/lib/cx";
import { useDbConnectedIds } from "@/features/database/ui/state/connectionsStore";

/** 持ち主の接続の数のまとめ「n つ接続中 · AI に見せる: n」（ツールパネルの DB の一覧の下の接続のまとめの行・全 DB の欄の下） */
export function ConnectionsSummary({ projectId, connections, className }: { projectId: number; connections: DbConnection[]; className: string }) {
  const connected = useDbConnectedIds(projectId).data ?? [];
  const live = connections.filter((c) => connected.includes(c.id)).length;
  const shown = connections.filter(isAiVisible);
  return (
    <div className={cx(className, "small muted")}>
      <span title="木・テーブル・SQL のタブでいまつないでいる接続の数">{live} つ接続中</span>
      <span aria-hidden>·</span>
      <span title={shown.length > 0 ? `チャットの AI に見せる接続: ${shown.map((c) => c.name).join("、")}` : "チャットの AI に見せる接続はありません"}>AI に見せる: {shown.length}</span>
    </div>
  );
}
