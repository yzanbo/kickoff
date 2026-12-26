import type { StorageOverview } from "@shared/storage/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { measuredText } from "./storageModel";

/** 測った時刻と、測っている印・［測り直す］（全体と種類の一覧で同じ形。overview は、出す種類だけに絞って渡せる） */
export function MeasuredLine({ overview, onMeasure }: { overview: StorageOverview; onMeasure: () => Promise<unknown> }) {
  const { busy, error, run } = useAction();
  const measuring = overview.kinds.some((k) => k.measuring);
  return (
    <span className="storage-measured muted small" role="status">
      {measuring && <span className="spinner" aria-hidden />}
      {measuredText(overview, (iso) => formatDayTime(iso))}
      <button type="button" className="btn" data-size="sm" disabled={measuring || busy !== null} onClick={() => void run("measure", onMeasure)}>
        測り直す
      </button>
      <ErrorText message={error} />
    </span>
  );
}
