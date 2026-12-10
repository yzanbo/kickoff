// 取り込む前の確かめ: 番号・名前・取り込んだあとの状態・控えから戻すか・つなぐチャットを並べ、取り込むかを聞く（まとめて取り込むときは、確かめてから押す）。
// 最初はキャンセルにピントを置く（Enter で誤って取り込まない。確かめのダイアログ ask と同じ）
import "./TaskImportDialog.css";
import { useEffect, useRef } from "react";
import { formatTaskNumber } from "@shared/chat/chatTask";
import { importStateOf } from "@shared/tasks/importing";
import type { PendingFolder } from "@shared/tasks/types";
import { Dialog } from "@/foundation/ui/kit/Dialog";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { askDialog } from "@/foundation/ui/kit/openDialog";
import { TaskStateBadge } from "@/features/chat/ui";
import { importChatsText, importNotesOf, importTitleOf } from "./pendingModel";

/** 取り込む前の確かめを開く（取り込むなら true。skipped は同じ番号のタスクがあって取り込まない数） */
export const askTaskImport = (list: readonly PendingFolder[], skipped: number) => askDialog<boolean>((done) => <TaskImportDialog list={list} skipped={skipped} onDone={done} />);

function TaskImportDialog({ list, skipped, onDone }: { list: readonly PendingFolder[]; skipped: number; onDone: (ok: boolean) => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);
  const actions = (
    <DialogActions cancelRef={cancelRef} onCancel={() => onDone(false)}>
      <button type="button" className="btn btn-primary" onClick={() => onDone(true)}>
        {list.length === 1 ? "取り込む" : `${list.length} 件を取り込む`}
      </button>
    </DialogActions>
  );
  return (
    <Dialog title={importTitleOf(list)} size={560} closeOnBackdrop={false} onClose={() => onDone(false)} actions={actions}>
      {importNotesOf(list, skipped).map((note) => (
        <p key={note} className="app-dialog-message">
          {note}
        </p>
      ))}
      <ul className="task-import-list">
        {list.map((p) => (
          <li key={p.folder} className="task-import-row">
            <span className="task-import-head">
              <span className="task-import-number">{formatTaskNumber(p.number)}</span>
              <span className="task-import-name" data-tip={`フォルダ「${p.folder}」`}>
                {p.name}
              </span>
              {p.backup && <span className="task-import-from">控えから</span>}
              <TaskStateBadge state={importStateOf(p)} />
            </span>
            {p.chats.length > 0 && <span className="task-import-chats">つなぐチャット: {importChatsText(p)}</span>}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
