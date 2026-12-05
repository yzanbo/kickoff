import "./SnippetDialog.css";
import { useCommandKeys } from "@/foundation/ui/commands";
import { useModalDialog } from "@/foundation/ui/hooks/useModalDialog";
import { CloseButton } from "@/foundation/ui/kit/IconButton";
import { dialogKeys } from "@/foundation/ui/kit/keys";
import { openSettings } from "@/features/settings/ui";
import { SnippetManager, type SnippetEditing } from "./SnippetManager";

/**
 * チャット欄の帯の「定型文を管理」で開くダイアログ。このプロジェクトで使う定型文（すべてのプロジェクトのものと、このプロジェクトかそのタグを選んだもの）を、
 * 設定と同じ SnippetManager で足す・直す・並べ替える・消す。ほかのプロジェクトのものも含めたすべては、設定の「定型文」で見る
 */
export function SnippetDialog({ projectId, initialEditing, onClose }: { projectId: number; initialEditing?: SnippetEditing; onClose: () => void }) {
  // 書きかけのフォームを、背景を押して消さない
  const { ref: dialogRef, ...dialog } = useModalDialog({ closeOnBackdrop: false });
  const closeKey = useCommandKeys(dialogKeys.close);
  return (
    <dialog ref={dialogRef} className="dialog floating app-dialog snippet-dialog" aria-label="定型文" onClose={onClose}>
      <div className="app-dialog-body">
        <div className="snippet-dialog-head">
          <h2 className="app-dialog-title">定型文</h2>
          <CloseButton title={closeKey ? `閉じる（${closeKey}）` : "閉じる"} iconSize={16} onClick={dialog.close} />
        </div>
        <SnippetManager projectId={projectId} initialEditing={initialEditing} />
        <div className="snippet-dialog-foot">
          <button
            type="button"
            className="link-button small"
            onClick={() => {
              dialog.close();
              openSettings("snippets");
            }}
          >
            ほかのプロジェクトのものも含めて、すべての定型文を設定で見る
          </button>
        </div>
      </div>
    </dialog>
  );
}
