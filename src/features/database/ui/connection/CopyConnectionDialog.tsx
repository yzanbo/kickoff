import "./CopyConnectionDialog.css";
import { useState, type FormEvent } from "react";
import { DB_ENGINE_LABELS, DB_ENVIRONMENT_LABELS, type DbConnection } from "@shared/database/types";
import { dbApi } from "@/features/database/ui/api";
import { useQuery } from "@/foundation/ui/query";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useModalDialog } from "@/foundation/ui/hooks/useModalDialog";
import { applyConnection } from "@/features/database/ui/state/connectionsStore";
import { useProjects } from "@/features/projects/ui";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { CheckField } from "@/foundation/ui/kit/Field";
import { connectionScope } from "@/features/database/ui/dbFormat";
import { ConnectionDialogTitle } from "./ConnectionDialogTitle";
import { copySourceProjects,copySourcesOf } from "./copySources";

/**
 * ほかのプロジェクトの DB の接続を、このプロジェクトに写すダイアログ（接続はプロジェクトごとなので、同じ DB を使うときに写す）。
 * 写す元には共通の接続も並べる（写すのはコピーで、元は残る。写した接続はこのプロジェクトのチャットの AI も使える）。
 * パスワードは「パスワードも写す」を選んだときだけ（初めはオフ）。写せたら写した接続を onCopied に渡す（全 DB の画面が開く）
 */
export function CopyConnectionDialog({ projectId, onCopied, onClose }: { projectId: number; onCopied?: (connection: DbConnection) => void; onClose: () => void }) {
  const { projects } = useProjects();
  const others = copySourceProjects(projects, projectId);
  // 読めなかったプロジェクトは null にして、一覧の下に名前を出す（黙って出さないと「接続がない」と見分けられない）
  const lists = useQuery(
    ["CopyConnectionDialog.lists", others.map((p) => p.id).join(",")],
    () => Promise.all(others.map(async (p) => ({ project: p, connections: await dbApi("GET /api/projects/:projectId/db-connections", { params: { projectId: p.id } }).catch((): DbConnection[] | null => null) }))),
    { keepPrevious: true },
  );
  const [picked, setPicked] = useState<number | null>(null);
  const [withPassword, setWithPassword] = useState(false);
  const action = useAction<"submit">();
  // 写す接続を選んだら、外側を押しても・画面を替えても閉じない（選ばないと写せないので、写している間もここに入る）
  const { ref: dialogRef, ...dialog } = useModalDialog({ onClose, closeOnBackdrop: picked === null });
  const { groups, failed } = copySourcesOf(lists.data ?? []);
  const pickedConnection = groups.flatMap((g) => g.connections).find((c) => c.id === picked);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (picked === null) return;
    // 送れたら閉じる（押し直したら前の失敗の文は消える）
    let copied: DbConnection | null = null;
    const ok = await action.run(
      "submit",
      async () => {
        copied = await dbApi("POST /api/projects/:projectId/db-connections/copy", { params: { projectId }, body: { from_id: picked, copy_password: withPassword } });
        applyConnection(copied);
      },
      { keepBusy: true },
    );
    if (!ok) return;
    dialog.close();
    if (copied) onCopied?.(copied);
  };

  return (
    <dialog ref={dialogRef} className="dialog floating app-dialog db-copy-dialog" aria-label="ほかのプロジェクトの接続を写す" {...dialog.dialogProps}>
      <form className="app-dialog-body" onSubmit={(e) => void submit(e)}>
        <ConnectionDialogTitle projectId={projectId} title="ほかのプロジェクトの接続を写す" particle="へ" />
        {lists.loading && <p className="muted small">読み込み中…</p>}
        {!lists.loading && groups.length === 0 && failed.length === 0 && <p className="muted small">写せる DB の接続がありません。</p>}
        {failed.length > 0 && <ErrorText message={`接続の一覧を読めなかったプロジェクト: ${failed.join("・")}`} />}
        <div className="db-copy-list">
          {groups.map((g) => (
            <fieldset key={g.project.id} className="db-copy-group">
              <legend>{g.project.name}</legend>
              {g.connections.map((c) => (
                <label key={c.id} className="db-copy-row">
                  <input type="radio" name="db-copy" checked={picked === c.id} onChange={() => setPicked(c.id)} />
                  <span className="db-copy-name">{c.name}</span>
                  <span className="muted small">
                    {DB_ENGINE_LABELS[c.engine]} · {DB_ENVIRONMENT_LABELS[c.environment]} · {connectionScope(c)}
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
        <CheckField
          label="パスワードも写す"
          help={pickedConnection && !pickedConnection.has_password ? "この接続にはパスワードが保存されていません" : "写さなければ、写したあとに入れ直します"}
          checked={withPassword}
          disabled={!pickedConnection?.has_password}
          onChange={setWithPassword}
        />
        <ErrorText message={action.error} />
        <DialogActions onCancel={() => dialog.close()} submit={{ label: "写す", busyLabel: "写しています…", busy: action.busy === "submit", disabled: picked === null }} />
      </form>
    </dialog>
  );
}
