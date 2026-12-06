import { useAction } from "@/foundation/ui/hooks/useAction";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { composerKeys, MessageField, useMessageField } from "@/features/composer/ui";

/** 書き直しの欄のキー（ほかの書き直しの欄と同じ、書き直しを保存する・やめる） */
const BUBBLE_EDIT_KEYS = { submit: composerKeys.saveEdit, cancel: composerKeys.cancelEdit };

/** 吹き出しの中の書き直しの欄（書き直しを保存するキーで送り直す・⇧Enter で改行・やめるキーでやめる）。onSend は確かめてやめたら false */
export function BubbleEditor({
  memoryKey,
  focusOnOpen,
  text,
  onChange,
  onCancel,
  onSend,
}: {
  /** 欄の鍵（離れる前に書いていたら、戻ったときにピントとキャレットを戻す） */
  memoryKey: string;
  /** この画面で開いたばかり（文の終わりにピントを置く） */
  focusOnOpen: boolean;
  text: string;
  onChange: (text: string) => void;
  onCancel: () => void;
  onSend: () => Promise<boolean>;
}) {
  // 送り直している間と、送れなかった理由
  const action = useAction<"send">();
  const sending = action.busy !== null;
  const send = async () => {
    if (!text.trim() || sending) return;
    await action.run("send", async () => {
      if (await onSend()) onCancel();
    });
  };
  // 開いたら文の終わりから書き始める（音声入力はない）
  const field = useMessageField({ value: text, onChange, onSubmit: () => void send(), onCancel, keys: BUBBLE_EDIT_KEYS, voice: false, focusEnd: focusOnOpen, memoryKey });
  return (
    <div className="bubble-editor">
      <MessageField field={field} rows={Math.min(12, Math.max(2, text.split("\n").length))} aria-label="発言を書き直す" />
      <ErrorText message={action.error} />
      <div className="bubble-editor-actions">
        <button type="button" className="btn" data-size="sm" disabled={sending} onClick={onCancel}>
          やめる
        </button>
        <button type="button" className="btn btn-primary" data-size="sm" disabled={sending || !text.trim()} onClick={() => void send()}>
          {sending ? "送信中…" : "送り直す"}
        </button>
      </div>
    </div>
  );
}
