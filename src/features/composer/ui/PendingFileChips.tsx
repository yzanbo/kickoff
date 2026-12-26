import { AttachmentChip } from "@/features/attachments/ui";
import { chipOf, type PendingFile } from "./draftFiles";

/** 選んだばかりの添付（アップロード中・済み・失敗）。× で外す。チャット欄と送信待ちの書き直しで共通 */
export function PendingFileChips({ files, onRemove }: { files: readonly (PendingFile & { previewUrl?: string })[]; onRemove: (key: string) => void }) {
  return files.map((f) => (
    <span key={f.key} className="composer-attachment">
      <AttachmentChip
        attachment={chipOf(f)}
        previewUrl={f.previewUrl}
        uploading={!f.attachment && !f.error}
        onRemove={() => onRemove(f.key)}
      />
      {f.error && <span className="error small">{f.error}</span>}
    </span>
  ));
}
