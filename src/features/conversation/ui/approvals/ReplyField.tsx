import "./ReplyField.css";
import type { TextareaHTMLAttributes } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { AttachButton, MessageField, PendingFileChips, type MessageFieldState, type useDraftFiles } from "@/features/composer/ui";

type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "onKeyDown" | "onKeyUp" | "onBlur" | "onSelect" | "className" | "title">;

/**
 * 承認・質問のカードで答えを書く欄（質問の「その他」・拒否の理由で共通）: チャット欄と同じく書いた分だけ伸びる複数行の欄と、
 * 添付（📎・貼り付け・ドラッグ＆ドロップ）のチップ、マイク。キーと音声は呼ぶ側の useMessageField、添付は useDraftFiles を渡す。
 * 欄の説明は、呼ぶ側の欄のキーの説明（keyHints）に、添付と音声入力の使い方を添える（音声入力のキーは、いまのキーから）。
 * onAttach: 添付を足し始めたとき（貼り付け・📎。質問の「その他」は、そこで「その他」を選ぶ）
 */
export function ReplyField({
  field,
  files,
  className,
  onAttach,
  keyHints,
  ...textarea
}: TextareaProps & {
  field: MessageFieldState;
  files: ReturnType<typeof useDraftFiles>;
  className?: string;
  onAttach?: () => void;
  /** 欄のキーの説明（「Enter で回答・⇧Enter で改行」。キーがなければ空で、説明から省く） */
  keyHints: string;
}) {
  const toggleKey = field.voice.toggleKey;
  const title = [keyHints, "画像は貼り付け・ドラッグ・📎 で添付できます", toggleKey ? `マイクか ${toggleKey} で音声入力` : "マイクで音声入力"].filter(Boolean).join("。");
  return (
    <>
      <div className={cx("reply-field", className, files.dragging && "file-over")} {...files.dropProps}>
        {files.files.length > 0 && (
          <div className="composer-attachments reply-field-attachments">
            <PendingFileChips files={files.files} onRemove={files.removeFile} />
          </div>
        )}
        <div className="reply-field-input">
          <MessageField
            field={field}
            title={title}
            {...textarea}
            onPaste={(e) => {
              onAttach?.();
              files.onPaste(e);
            }}
          />
          <AttachButton onOpen={onAttach} onFiles={files.addFiles} />
          {field.voice.button}
        </div>
      </div>
      {field.voice.error}
    </>
  );
}
