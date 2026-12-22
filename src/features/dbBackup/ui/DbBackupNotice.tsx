import { useAction } from "@/foundation/ui/hooks/useAction";
import { TopNotice } from "@/foundation/ui/kit/TopNotice";
import { dbBackupApi, useDbBackupStatus } from "./api";
import { noticeTextOf } from "./noticeModel";

/** DB が壊れている・控えを何日も取れていないときの知らせ（閉じても、直っていなければ 1 日たつとまた出る） */
export function DbBackupNotice() {
  const notice = useDbBackupStatus().data?.notice ?? null;
  const { busy, result, run } = useAction();
  if (notice === null) return null;
  const { title, detail, dismiss } = noticeTextOf(notice);
  return (
    <TopNotice tone={notice.kind === "damaged" ? "ng" : undefined} title={title} detail={detail} error={result?.kind === "error" ? result.text : null}>
      <button type="button" className="btn" disabled={busy !== null} onClick={() => void run("dismiss", () => dbBackupApi("POST /api/db-backup/dismiss"))}>
        {dismiss}
      </button>
    </TopNotice>
  );
}
