import { progressText, ratioOf, type ChatTaskProgress } from "@shared/chat/chatProgress";
import { RowProgress, type RowProgressValue } from "@/foundation/ui/kit/RowProgress";

/** チャットに添えた進みの、塗る割合と文（出すものがなければ null） */
export function rowProgressOf(progress: ChatTaskProgress | null | undefined): RowProgressValue | null {
  const ratio = progress ? ratioOf(progress.checked, progress.total) : null;
  return progress && ratio !== null ? { ratio, label: progressText(progress) } : null;
}

/**
 * チャットの行・カードの背景に塗る、タスクの作業の進み（progress が null なら出さない）。同じ一覧のどの行に出すかは使う所が決める
 * （子チャットも並ぶ一覧は nearestProgress、サイドバーは行の表）。親の要素に ROW_PROGRESS_HOST を付ける。
 * labelId は、押すボタンの外に置く行だけ（RowProgress と同じ）
 */
export function ChatProgress({ progress, labelId }: { progress: ChatTaskProgress | null | undefined; labelId?: string }) {
  const value = rowProgressOf(progress);
  return value && <RowProgress {...value} labelId={labelId} />;
}
