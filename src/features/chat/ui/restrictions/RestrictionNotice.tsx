import "./ChatRestrictionsControl.css";
import { TriangleAlert } from "lucide-react";
import { restrictionNotice } from "@shared/chat/restrictionNotice";

/**
 * 制限をオフにしたチャットの入力欄上に出す警告。
 * onOpen を渡したときはボタンとして描画し、クリックで制限ポップオーバーを開ける（変更不可のときは onOpen を渡さず表示のみ）
 */
export function RestrictionNotice({
  sandboxEnabled,
  editScopeEnabled,
  draft = false,
  onOpen,
  noticeId,
}: {
  sandboxEnabled: boolean | undefined;
  editScopeEnabled: boolean | undefined;
  draft?: boolean;
  onOpen?: () => void;
  noticeId?: string;
}) {
  const notice = restrictionNotice(sandboxEnabled, editScopeEnabled, draft);
  if (!notice) return null;
  if (onOpen) {
    return (
      <button type="button" className="chat-restrictions-notice is-interactive composer-notice small warn-text" data-restriction-notice={noticeId} onClick={onOpen}>
        <TriangleAlert size={13} aria-hidden />
        <span>{notice}</span>
      </button>
    );
  }
  return (
    <p className="chat-restrictions-notice composer-notice small warn-text">
      <TriangleAlert size={13} aria-hidden />
      <span>{notice}</span>
    </p>
  );
}
