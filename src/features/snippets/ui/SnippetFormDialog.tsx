import type { AppDialogProps } from "@/foundation/ui/shell/points";
import { SnippetDialog } from "./SnippetDialog";
import type { SnippetDialogRequest } from "./snippetFormRequest";

/** AI が頼んだときの定型文のダイアログ（新しい定型文の編集欄を開いた形。頼み直したら編集欄から描き直す） */
export function SnippetFormDialog({ detail, onClose }: AppDialogProps) {
  const request = detail as SnippetDialogRequest;
  return <SnippetDialog key={request.seq} projectId={request.projectId} initialEditing="new" onClose={onClose} />;
}
