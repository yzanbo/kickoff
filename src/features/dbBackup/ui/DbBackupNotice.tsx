import "./DbBackupNotice.css";
import { openExternal } from "@/foundation/ui/external/native";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { TopNotice } from "@/foundation/ui/kit/TopNotice";
import { dbBackupApi, useDbBackupStatus } from "./api";
import { restoreBackup } from "./native";
import { noticeTextOf } from "./noticeModel";

/**
 * DB が壊れている・控えを何日も取れていないときの知らせ（閉じても、直っていなければ 1 日たつとまた出る）と、
 * 控えに戻した・新しく始めたあとの知らせ（閉じるまで残る）
 */
export function DbBackupNotice() {
  const notice = useDbBackupStatus().data?.notice ?? null;
  const { busy, result, run, guard } = useAction();
  if (notice === null) return null;
  const { title, lines, restore, dismiss } = noticeTextOf(notice);
  const detail = lines.map(({ text, path }) => (
    <div key={`${text}\n${path ?? ""}`} className="db-backup-line">
      {text}
      {path !== null && (
        <button type="button" className="btn" onClick={() => void guard(() => openExternal({ kind: "reveal", path }))}>
          場所を開く
        </button>
      )}
    </div>
  ));
  return (
    <TopNotice tone={notice.kind === "damaged" ? "ng" : undefined} title={title} detail={detail} error={result?.kind === "error" ? result.text : null}>
      {restore !== null && (
        <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void run("restore", restoreBackup)}>
          {restore}
        </button>
      )}
      <button type="button" className="btn" disabled={busy !== null} onClick={() => void run("dismiss", () => dbBackupApi("POST /api/db-backup/dismiss"))}>
        {dismiss}
      </button>
    </TopNotice>
  );
}
