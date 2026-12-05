import "./FileRestoreDialog.css";
import { useEffect, useRef, type ReactNode } from "react";
import { FILE_RESTORE_LABELS, NOT_SNAPSHOTTED_NOTE, SNAPSHOT_MAX_FILE_BYTES, type FileRestorePlan, type RestoreFile } from "@shared/chat/fileRestore";
import { Dialog } from "@/foundation/ui/kit/Dialog";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { openDialog } from "@/foundation/ui/kit/openDialog";
import { FILE_RESTORE_TITLES, restoreHeading, restoreMessage, type FileRestoreChoice, type FileRestoreMode } from "./fileRestoreModel";
import { useFileRestoreChoice } from "./useFileRestoreChoice";

/** 戻す前の一覧を見せて、ファイルも戻すかを決めてもらう（やめたら null） */
export const askFileRestore = (mode: FileRestoreMode, plan: FileRestorePlan) =>
  new Promise<FileRestoreChoice | null>((resolve) => openDialog((close) => <FileRestoreDialog mode={mode} plan={plan} onDone={(choice) => (resolve(choice), close())} />));

/**
 * 巻き戻しの確かめ（ファイルの一覧つき）: 戻すファイル（戻すと起きること）・ほかから変わったファイル（選んだものだけ戻す。初めは選ばない）・
 * 控えなかったファイル・もうない作業場所を並べる。send は「会話だけ」「ファイルも」を選んで送り直し、files はファイルだけを戻す。
 * 最初はキャンセルにピントを置く（Enter で誤って戻さない。確かめのダイアログ ask と同じ）
 */
function FileRestoreDialog({ mode, plan, onDone }: { mode: FileRestoreMode; plan: FileRestorePlan; onDone: (choice: FileRestoreChoice | null) => void }) {
  const { selected, toggle, restorable, choice } = useFileRestoreChoice(plan);
  const cancelRef = useRef<HTMLButtonElement>(null);
  // 決めたあとの閉じる知らせ（Esc・背景と同じ）では、もう答えない
  const done = useRef(false);
  const finish = (result: FileRestoreChoice | null) => {
    if (done.current) return;
    done.current = true;
    onDone(result);
  };
  useEffect(() => cancelRef.current?.focus(), []);

  const actions = (
    <DialogActions className="app-dialog-actions" cancelRef={cancelRef} onCancel={() => finish(null)}>
      {mode === "send" ? (
        <>
          <button type="button" className="btn btn-primary" onClick={() => finish(choice(false))}>
            会話だけ戻して送り直す
          </button>
          <button type="button" className="btn" disabled={!restorable} onClick={() => finish(choice(true))}>
            ファイルも戻して送り直す
          </button>
        </>
      ) : (
        <button type="button" className="btn btn-danger" disabled={!restorable} onClick={() => finish(choice(true))}>
          ファイルを戻す
        </button>
      )}
    </DialogActions>
  );

  return (
    <Dialog title={FILE_RESTORE_TITLES[mode]} size={560} closeOnBackdrop={false} onClose={() => finish(null)} actions={actions}>
      <p className="app-dialog-message">{restoreMessage(mode, plan)}</p>
      <FileGroup title={restoreHeading(plan)}>
        {plan.files.map((f) => (
          <FileRow key={f.path} file={f} />
        ))}
      </FileGroup>
      {plan.changed_elsewhere.length > 0 && (
        <FileGroup
          title={`ほかから変わったファイル（${plan.changed_elsewhere.length} 個）`}
          help="作業のあとで、ほかのチャットやアプリの外で変わったファイルです。選んだものだけ戻します（いまの中身はゴミ箱に写します）。"
        >
          {plan.changed_elsewhere.map((f) => (
            <FileRow key={f.path} file={f} checked={selected.has(f.path)} onCheck={(on) => toggle(f.path, on)} />
          ))}
        </FileGroup>
      )}
      {plan.skipped.length > 0 && (
        <FileGroup title={`控えなかったファイル（${plan.skipped.length} 個。戻りません）`} help={`${SNAPSHOT_MAX_FILE_BYTES / 1024 / 1024} MB より大きいか、読めなかったファイルです。`}>
          {plan.skipped.map((p) => (
            <li key={p} className="file-restore-row">
              <span className="file-restore-name">{p}</span>
            </li>
          ))}
        </FileGroup>
      )}
      {plan.missing_workplaces.length > 0 && (
        <FileGroup title="もうない作業場所（そこで変わったファイルは戻りません）">
          {plan.missing_workplaces.map((p) => (
            <li key={p} className="file-restore-row">
              <span className="file-restore-name">{p}</span>
            </li>
          ))}
        </FileGroup>
      )}
      <p className="file-restore-note">{NOT_SNAPSHOTTED_NOTE}</p>
    </Dialog>
  );
}

/** 一覧の 1 つの組（見出し・説明・行。行がなければ見出しだけ） */
function FileGroup({ title, help, children }: { title: string; help?: string; children: ReactNode[] }) {
  return (
    <section className="file-restore-group">
      <h3 className="file-restore-group-title">{title}</h3>
      {help && <p className="file-restore-help">{help}</p>}
      {children.length > 0 && <ul className="file-restore-list">{children}</ul>}
    </section>
  );
}

/** ファイルの 1 行（作業場所からの名前と、戻すと起きること。onCheck があれば選べる） */
function FileRow({ file, checked, onCheck }: { file: RestoreFile; checked?: boolean; onCheck?: (on: boolean) => void }) {
  const name = (
    <span className="file-restore-name" data-tip={file.path}>
      {file.name}
    </span>
  );
  return (
    <li className="file-restore-row">
      {onCheck ? (
        <label className="file-restore-check">
          <input type="checkbox" checked={checked} onChange={(e) => onCheck(e.target.checked)} />
          {name}
        </label>
      ) : (
        name
      )}
      <span className="file-restore-change">{FILE_RESTORE_LABELS[file.change]}</span>
    </li>
  );
}
