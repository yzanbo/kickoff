import "./UpdateNotice.css";
import { saveSettings } from "@/foundation/ui/settings/appSettings";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { useCell } from "@/foundation/ui/store/cell";
import { releaseNotesUrl, RELEASES_URL } from "@shared/updates/distribution";
import { updateVersionOf } from "@shared/updates/state";
import { NOTICE_ACTION_LABELS, noticeOf, showsBadge, type NoticeAction } from "./updateNoticeModel";
import { updatesNative } from "./native";
import { updatesCell } from "./updatesStore";

/** ［このバージョンは飛ばす］: 飛ばしたバージョンをアプリの設定に覚え（次の確かめで印を付けない）、いまの印を消す */
async function skipVersion(version: string) {
  await saveSettings({ skipped_update_version: version });
  updatesNative.skip();
}

function runAction(action: NoticeAction, version: string | null) {
  if (action === "install") updatesNative.install();
  else if (action === "cancel") updatesNative.cancelInstall();
  else if (action === "skip" && version) void skipVersion(version).catch(reportFailure("このバージョンを飛ばせませんでした"));
  else if (action === "notes" && version) updatesNative.openPage(releaseNotesUrl(version));
  else if (action === "releases") updatesNative.openPage(RELEASES_URL);
}

/** 設定のダイアログのいちばん上の更新の知らせ（新しいバージョン・ダウンロードの進み具合・作業が終わるのを待っている・入れられなかった・手で確かめた結果） */
export function UpdateNotice() {
  const snapshot = useCell(updatesCell);
  const notice = snapshot && noticeOf(snapshot.state, snapshot.build.version);
  if (!snapshot || !notice) return null;
  const version = updateVersionOf(snapshot.state);
  return (
    <div className="update-notice" data-tone={notice.tone} role="status">
      <span className="update-notice-text">{notice.text}</span>
      {notice.percent !== null && <progress className="update-notice-progress" max={100} value={notice.percent} />}
      {notice.actions.length > 0 && (
        <span className="update-notice-actions">
          {notice.actions.map((action) => (
            <button key={action} type="button" className={action === "install" ? "btn btn-primary" : "btn"} data-size="sm" onClick={() => runAction(action, version)}>
              {NOTICE_ACTION_LABELS[action]}
            </button>
          ))}
        </span>
      )}
    </div>
  );
}

/** ステータスバーの ⚙ に重ねる印（新しいバージョンを入れるか飛ばすまで残す） */
export function UpdateBadge() {
  const shown = useCell(updatesCell, (s) => s !== null && showsBadge(s.state));
  return shown ? <span className="update-badge" role="img" aria-label="新しいバージョンがあります" /> : null;
}
