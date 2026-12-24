import "./MissingFolderNotice.css";
import { FolderOpen, TriangleAlert, X } from "lucide-react";
import type { NoteArea } from "@shared/notes/areas";
import { areaField } from "@shared/notes/areas";
import type { NoteList } from "@shared/notes/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Notice } from "@/foundation/ui/kit/Notice";
import { canOpenExternal, openExternal } from "@/foundation/ui/external/native";
import { notesApi } from "./api";
import { invalidateNoteList } from "./store";

interface MissingFolderNoticeProps {
  projectId: number;
  area: NoteArea;
  /** その置き場の一覧（まだ読んでいなければ何も出さない） */
  list: NoteList | undefined;
  /** このフォルダのものだけを出す（タスクの画面。省けば置き場のすべて） */
  only?: string;
}

/**
 * Kickoff が決まった名前で使うフォルダが消えた（Finder で消した・名前を変えた・動かした）知らせ。空のフォルダを作り直すボタンは付けない
 * （元のフォルダを戻すときに、同じ名前でぶつかるため）。× で閉じると、フォルダが一度戻って、また消えるまで出ない（コアが覚える）
 */
export function MissingFolderNotice({ projectId, area, list, only }: MissingFolderNoticeProps) {
  const missing = (list?.missing ?? []).filter((m) => only === undefined || m.path === only);
  if (!list || missing.length === 0) return null;
  const dismiss = async (path: string) => {
    try {
      await notesApi("POST /api/projects/:projectId/notes/missing-folder/dismiss", { params: { projectId }, body: { path, ...areaField(area) } });
      invalidateNoteList(projectId, area);
    } catch (e) {
      void reportFailure("閉じられませんでした")(e);
    }
  };
  return missing.map(({ path, label, recreated }) => (
    <Notice key={path} look="boxed" className="missing-folder-notice" role="status">
      <TriangleAlert size={14} aria-hidden />
      <div className="missing-folder-text">
        「{label}」のフォルダが見つかりません。{recreated ? "新しくできたフォルダの中身を元のフォルダへ移してから、元のフォルダを戻してください。" : "元の場所に戻してください。"}
        {canOpenExternal() && (
          <button type="button" className="btn btn-sm" onClick={() => void openExternal({ kind: "path", path: list.dir }).catch(reportFailure("開けませんでした"))}>
            <FolderOpen size={13} aria-hidden /> Finder で場所を開く
          </button>
        )}
      </div>
      <IconButton icon={X} size="sm" iconSize={13} label="閉じる" title="閉じる（フォルダが一度戻って、また見つからなくなるまで出しません）" onClick={() => void dismiss(path)} />
    </Notice>
  ));
}
