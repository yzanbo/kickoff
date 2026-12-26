// まとめて消している進みと、消し終えた・途中で終わったあとの知らせ（全体と種類の一覧の上に出す）
import type { StorageOverview } from "@shared/storage/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { CloseButton } from "@/foundation/ui/kit/IconButton";
import { Notice } from "@/foundation/ui/kit/Notice";
import { storageApi } from "./api";
import { removalText } from "./storageModel";

/** done は、全部消せた結果の文（トーストだけだと設定のダイアログの陰になるので、ここにも出す。残ったものがあれば notice が出る） */
export function StorageRemovalNotes({ overview: { removal, notice }, done }: { overview: StorageOverview; done: string | null }) {
  const { error, guard } = useAction();
  return (
    <>
      {removal && (
        <p className="storage-removing small" role="status">
          <span className="spinner" aria-hidden />
          {removalText(removal)}
        </p>
      )}
      {!removal && !notice && done !== null && (
        <p className="small" role="status">
          {done}
        </p>
      )}
      {notice && (
        <Notice look="boxed" className="storage-notice small" role="status">
          <div className="storage-notice-text">
            {notice.text}
            {notice.details.length > 0 && (
              <ul>
                {notice.details.map(({ label, reason }, i) => (
                  <li key={i}>{`${label}: ${reason}`}</li>
                ))}
              </ul>
            )}
            <ErrorText message={error} />
          </div>
          <CloseButton label="知らせを閉じる" size="sm" onClick={() => void guard(() => storageApi("POST /api/storage/notice/dismiss"))} />
        </Notice>
      )}
    </>
  );
}
