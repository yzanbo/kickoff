import "./ApprovalDenyForm.css";
import type { Attachment } from "@shared/chat/types";
import { PLAIN_SUBMIT, useDraftFiles, useDraftText, useMessageField, type ComposerDraft } from "@/features/composer/ui";
import { ReplyField } from "./ReplyField";
import { denyFormModel } from "./denyFormModel";

/**
 * 承認の拒否の欄: 理由（任意）をチャット欄と同じく書いた分だけ伸びる複数行の欄で書き（Enter で拒否・Shift+Enter で改行・Esc で戻る）、
 * 画像などを添付（📎・貼り付け・ドラッグ＆ドロップ）し、マイクで音声入力できる。理由も添付もなければ「理由なしで拒否」になる。
 * 添付はコアが理由の文にパスを書き添えて AI に渡し、AI はファイルを読むツールで読む（質問の「その他」と同じ）。
 * 理由と添付は承認の書きかけの店（draft）に残し、欄が外れても・「戻る」で閉じても戻す（別ウィンドウで書いても映る）
 */
export function ApprovalDenyForm({ draft, focusOnOpen, sending, onBack, onDeny }: {
  draft: ComposerDraft;
  /** 「拒否…」を押して開いたとき（文の終わりにピントを置く。開いたまま画面を離れて戻ったときは、離れる前にピントがあったときだけ戻す） */
  focusOnOpen: boolean;
  sending: boolean;
  onBack: () => void;
  onDeny: (reason: { message?: string; attachments?: Attachment[] }) => void;
}) {
  const [message, setMessage] = useDraftText(draft);
  const files = useDraftFiles(draft);
  const model = denyFormModel({ message, attachments: files.attachments, uploading: files.uploading });
  const deny = () => {
    if (sending || !model.canDeny) return;
    onDeny(model.reason);
  };
  const field = useMessageField({ value: message, onChange: setMessage, onSubmit: deny, onCancel: onBack, focusEnd: focusOnOpen, memoryKey: draft.id });
  return (
    <div className="approval-deny">
      <ReplyField
        field={field}
        files={files}
        className="approval-deny-field"
        rows={2}
        placeholder="拒否の理由や、代わりにしてほしいこと（任意）"
        aria-label="拒否の理由"
        title="Enter で拒否・Shift+Enter で改行・Esc で戻る。画像は貼り付け・ドラッグ・📎 で添付できます。マイクか ⌘⇧Space で音声入力"
      />
      <div className="approval-deny-actions">
        <span className="approval-deny-hint muted small">Enter で拒否・Shift+Enter で改行・Esc で戻る</span>
        <button type="button" className="btn" disabled={sending} onClick={onBack}>
          戻る
        </button>
        <button type="button" className="btn btn-danger" disabled={sending || !model.canDeny} title={model.title} onClick={() => field.submit(PLAIN_SUBMIT)}>
          {model.label}
        </button>
      </div>
    </div>
  );
}
