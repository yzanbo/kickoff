import "./NoProjectsGuide.css";
import { useCommandKeys } from "@/foundation/ui/commands";
import { CloseButton } from "@/foundation/ui/kit/IconButton";
import { dialogKeys } from "@/foundation/ui/kit/keys";
import { useModalDialog } from "@/foundation/ui/hooks/useModalDialog";
import { useVisibleProjects } from "./useVisibleProjects";
import { NoProjectsWelcome } from "./ProjectsEmpty";

/**
 * プロジェクトがないのに新しいチャットを始めようとしたときの案内（App が出す。openNoProjectsGuide）。
 * 全プロジェクトの画面の空のときと同じ案内（NoProjectsWelcome）を、新しいチャット向けの文にしてダイアログで出す。
 * 作る・取り込むを押すと、これを閉じて新しいプロジェクトのダイアログを開く（作ると、そのプロジェクトで新しいチャットが開く）
 */
export function NoProjectsGuide({ onClose }: { onClose: () => void }) {
  // 開いた直後に ✕ ボタンへピントが当たって枠が出ないよう、ダイアログ自体にピントを置く
  const { ref: dialogRef, ...dialog } = useModalDialog({ focusSelf: true });
  const { archived } = useVisibleProjects();
  const closeKey = useCommandKeys(dialogKeys.close);
  return (
    <dialog ref={dialogRef} className="dialog floating no-projects-guide" tabIndex={-1} aria-label="チャットはプロジェクトの中で始めます" onClose={onClose} {...dialog.backdropProps}>
      <CloseButton title={closeKey ? `閉じる（${closeKey}）` : "閉じる"} iconSize={16} className="no-projects-guide-close" onClick={dialog.close} />
      <NoProjectsWelcome archived={archived.length} forNewChat onPick={dialog.close} />
    </dialog>
  );
}
