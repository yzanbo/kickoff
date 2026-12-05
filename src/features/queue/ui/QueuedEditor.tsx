import "./QueuedRow.css";
import { Check, SendHorizontal, X } from "lucide-react";
import type { Attachment } from "@shared/chat/types";
import { useCommandKeys } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { AttachmentChips } from "@/features/attachments/ui";
import { AttachButton, composerKeys, MessageField, PendingFileChips, useDraftFiles, useMessageField } from "@/features/composer/ui";
import { queuedFilesDraft } from "./queuedEditDrafts";
import { queueKeys } from "./keys";

/** 書き直す欄のキー（保存する・保存していま送る・やめる。いま送るキーを保存するキーより先に見る） */
const EDITOR_KEYS = { submit: composerKeys.saveEdit, now: queueKeys.saveEditAndSendNow, cancel: composerKeys.cancelEdit };

/**
 * 送信待ちの指示を書き直す欄（書き直しを保存するキーで保存・保存していま送るキーで保存していま送る（チャット欄の「いま」と同じ。作業中なら止めずにいまのやり取りに足す）・
 * ⇧Enter で改行・やめるキーでやめる）。⌘ を押している間は、⌘Enter で使われる「保存していま送る」のボタンを青く光らせる（チャット欄と同じ）。
 * 添付は上にすべて並べ、× で外せる。📎・貼り付け・ドラッグ＆ドロップで足せる（チャット欄と同じく、選んだ時点でアップロードする）。
 * 音声入力もチャット欄と同じマイク（キャレットの位置に入れる。録音中の保存するキーは入れて保存・保存していま送るキーは入れて保存していま送る・録音の開始・停止とやめるは音声のキー）。
 * ボタン（マイク・📎・保存・保存していま送る・やめる）は入力欄の右に並べ、入力欄が縦に伸びたら上にそろえる。保存と送るは名前の書き直し（InlineName）・チャット欄と同じく緑
 */
export function QueuedEditor({
  id,
  chatId,
  focusOnOpen,
  index,
  withGrip,
  busy,
  ready,
  text,
  attachments,
  onChange,
  onAttachmentsChange,
  onSave,
  onSaveAndSend,
  onCancel,
}: {
  /** 書き直している指示の ID（いくつも開いているとき、開いたばかりの欄を見えるところへ動かすのに使う） */
  id: string;
  chatId: number;
  /** この画面で開いたばかり（文の終わりにピントを置く。戻ったときに開いていた欄は、離れる前にピントがあったときだけ戻す） */
  focusOnOpen: boolean;
  /** 送る順番（0 から。ほかの行と同じく番号を出す） */
  index: number;
  /** ほかの行につまみの印があるか（あれば同じ幅を空けて、番号の位置をそろえる） */
  withGrip: boolean;
  /** 作業中か（「いま送る」の説明を変える。作業中は止めずにいまのやり取りに足す） */
  busy: boolean;
  /** 次に送る指示で、作業は終わり、書き直しが終わるのを待っている（保存・やめると送る。ボタンの説明に添える。案内は見出しに 1 か所だけ出す） */
  ready?: boolean;
  text: string;
  /** 残しておく添付（外したものは除いたもの） */
  attachments: Attachment[];
  onChange: (text: string) => void;
  onAttachmentsChange: (attachments: Attachment[]) => void;
  /** 保存する添付（残したもの ＋ 足してアップロードできたもの） */
  onSave: (attachments: Attachment[]) => void;
  /** 保存して、いま送る（queue.saveEditAndSendNow のキー・ボタン） */
  onSaveAndSend: (attachments: Attachment[]) => void;
  onCancel: () => void;
}) {
  // 足した添付は書き直しの書きかけに残す（欄が外れても戻し、アップロードの途中で外れても終わった分を入れる）
  const filesDraft = queuedFilesDraft(chatId, id);
  const files = useDraftFiles(filesDraft);
  // アップロードの途中は保存しない（足した添付が抜け落ちないように）
  const save = (send = false) => {
    if (files.uploading) return;
    const all = [...attachments, ...files.attachments];
    if (send) onSaveAndSend(all);
    else onSave(all);
  };
  // 保存するキーで保存・保存していま送るキーで保存していま送る（チャット欄の「いま」と同じ）・やめるキーでやめる。
  // ⌘ を押している間は、⌘Enter で使われる「保存していま送る」のボタンを光らせる
  // 開いたら文の終わりから書き始める（離れる前に書いていたら、戻ったときにピントとキャレットを戻す）
  const field = useMessageField({ value: text, onChange, onSubmit: (how) => save(how === "now"), onCancel, keys: EDITOR_KEYS, focusEnd: focusOnOpen, memoryKey: filesDraft.id });
  const sendLabel = busy ? "保存していま送る（止めずに、いまのやり取りに足す）" : "保存していま送る";
  // ボタンの説明に添えるキー（キーがなければ添えない）
  const saveKey = useCommandKeys(composerKeys.saveEdit);
  const nowKey = useCommandKeys(queueKeys.saveEditAndSendNow);
  const cancelKey = useCommandKeys(composerKeys.cancelEdit);
  const withKey = (name: string, key: string | null) => (key ? `${name}（${key}）` : name);
  const hasAttachments = attachments.length > 0 || files.files.length > 0;
  return (
    <div className={cx("queued-row editing", files.dragging && "file-over")} data-id={id} {...files.dropProps}>
      {withGrip && <span className="queued-grip queued-grip-space" aria-hidden />}
      <span className="queued-index" aria-label={`${index + 1} 番目`}>
        {index + 1}
      </span>
      <div className="queued-editor-body">
        {hasAttachments && (
          <div className="composer-attachments queued-editor-attachments">
            <AttachmentChips attachments={attachments} onRemove={(a) => onAttachmentsChange(attachments.filter((x) => x.id !== a.id))} />
            <PendingFileChips files={files.files} onRemove={files.removeFile} />
          </div>
        )}
        {/* 入力欄の右にボタンを並べる（添付があっても入力欄の横。入力欄が縦に伸びたら上にそろえる） */}
        <div className="queued-editor-line">
          <MessageField
            field={field}
            className="queued-editor"
            // 高さは文に合わせる（折り返した行も含めて全部見せる。CSS の field-sizing）
            rows={1}
            aria-label="待ちの指示を書き直す"
            onPaste={files.onPaste}
          />
          <div className="queued-editor-actions">
            {field.voice.button}
            <AttachButton iconSize={13} onFiles={files.addFiles} />
            <IconButton
              icon={Check}
              label="保存"
              title={files.uploading ? "アップロードが終わるまでお待ちください" : withKey(ready ? "保存して送る" : "保存", saveKey)}
              iconSize={13}
              className="queued-editor-ok"
              disabled={files.uploading}
              // 録音中なら、止めて起こした文を入れてから保存する
              onClick={() => field.submit("plain")}
            />
            <IconButton
              icon={SendHorizontal}
              label={sendLabel}
              title={files.uploading ? "アップロードが終わるまでお待ちください" : withKey(sendLabel, nowKey)}
              iconSize={13}
              className={cx("queued-editor-send", field.held.held === "meta" && "held")}
              disabled={files.uploading}
              onClick={() => field.submit("now")}
            />
            <IconButton
              icon={X}
              label="やめる"
              title={ready ? `やめる（${cancelKey ? `${cancelKey}。` : ""}元の文のまま送ります）` : withKey("やめる", cancelKey)}
              iconSize={13}
              onClick={onCancel}
            />
          </div>
        </div>
        {field.voice.error}
      </div>
    </div>
  );
}
