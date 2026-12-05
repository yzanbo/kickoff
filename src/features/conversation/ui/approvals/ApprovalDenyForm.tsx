import "./ApprovalDenyForm.css";
import type { Attachment } from "@shared/chat/types";
import { useCommandKeys } from "@/foundation/ui/commands";
import { composerKeys, keyHints, useDraftFiles, useDraftText, useMessageField, type ComposerDraft } from "@/features/composer/ui";
import { conversationKeys } from "@/features/conversation/ui/keys";
import { ReplyField } from "./ReplyField";
import { denyFormModel } from "./denyFormModel";

/** 拒否の理由の欄のキー（拒否する・戻る） */
const DENY_FIELD_KEYS = { submit: conversationKeys.deny, cancel: conversationKeys.denyBack };

/**
 * 承認の拒否の欄: 理由（任意）をチャット欄と同じく書いた分だけ伸びる複数行の欄で書き（拒否するキーで拒否・⇧Enter で改行・戻るキーで戻る）、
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
  const field = useMessageField({ value: message, onChange: setMessage, onSubmit: deny, onCancel: onBack, keys: DENY_FIELD_KEYS, focusEnd: focusOnOpen, memoryKey: draft.id });
  // 欄の説明と下の案内に出すキー（キーがなければ省く）
  const denyKey = useCommandKeys(conversationKeys.deny);
  const newlineKey = useCommandKeys(composerKeys.newline);
  const backKey = useCommandKeys(conversationKeys.denyBack);
  const hints = keyHints([[denyKey, "拒否"], [newlineKey, "改行"], [backKey, "戻る"]]);
  return (
    <div className="approval-deny">
      <ReplyField
        field={field}
        files={files}
        className="approval-deny-field"
        rows={2}
        placeholder="拒否の理由や、代わりにしてほしいこと（任意）"
        aria-label="拒否の理由"
        keyHints={hints}
      />
      <div className="approval-deny-actions">
        {hints && <span className="approval-deny-hint muted small">{hints}</span>}
        <button type="button" className="btn" disabled={sending} onClick={onBack}>
          戻る
        </button>
        <button type="button" className="btn btn-danger" disabled={sending || !model.canDeny} title={model.title} onClick={() => field.submit("plain")}>
          {model.label}
        </button>
      </div>
    </div>
  );
}
