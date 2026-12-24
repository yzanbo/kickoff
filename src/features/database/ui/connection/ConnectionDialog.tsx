import "./ConnectionDialog.css";
import { useState, type FormEvent } from "react";
import { errorMessage } from "@shared/foundation/errors";
import { isAiVisible } from "@shared/database/aiVisibility";
import { parseDbUrl } from "@shared/database/dbUrl";
import { DB_AI_ACCESSES, DB_AI_ACCESS_LABELS, DB_DEFAULT_PORTS, DB_ENVIRONMENTS, DB_ENVIRONMENT_DEFAULTS, DB_ENVIRONMENT_LABELS, DB_SSH_UNKNOWN_HOST, DB_WRITE_CHECKS, DB_WRITE_CHECK_LABELS, type DbAiAccess, type DbConnection, type DbEngine, type DbEnvironment, type DbSsh, type DbWriteCheck } from "@shared/database/types";
import type { DbConnectionTestResult } from "@shared/database/api";
import { dbApi, dbOne } from "@/features/database/ui/api";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useModalDialog } from "@/foundation/ui/hooks/useModalDialog";
import { applyConnection } from "@/features/database/ui/state/connectionsStore";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { CheckField, Field } from "@/foundation/ui/kit/Field";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { ConnectionSslFields, EngineTiles } from "./ConnectionBasicFields";
import { ConnectionDialogTitle } from "./ConnectionDialogTitle";
import { bodyOf, formOf, isFormWritten, testResultText, type ConnectionForm, type PrepForm, type SetPart, type SshForm } from "./connectionForm";
import { ConnectionNoteField } from "./ConnectionNoteField";
import { ConnectionPrepFields } from "./ConnectionPrepFields";
import { ConnectionSshFields } from "./ConnectionSshFields";
import { DbFailureHelp } from "./DbFailureDialog";
import { SecretField } from "./SecretField";
import { SshHostKeyDialog } from "./SshHostKeyDialog";
import { isFileDb } from "@shared/database/connectionShape";
import { useIsCommonProject } from "@/features/projects/ui";

/**
 * DB の接続を登録・編集するダイアログ。URL を貼れば欄が埋まり、「つながるか試す」の結果をその場に出す。
 * 新しく作るときは、環境を選ぶと読み取り専用・AI に見せるかを環境の既定にそろえる（あとで変えられる）
 */
export function ConnectionDialog({
  projectId,
  connection,
  worktree,
  onSaved,
  onClose,
}: {
  projectId: number;
  /** 編集する接続（null なら新しく作る） */
  connection: DbConnection | null;
  worktree: string | null;
  /** 保存できたら（閉じる前。全 DB の画面が作った接続を開く） */
  onSaved?: (connection: DbConnection) => void;
  onClose: () => void;
}) {
  const editing = connection !== null;
  const [initial] = useState<ConnectionForm>(() => formOf(connection));
  const [form, setForm] = useState(initial);
  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState<string>();
  const [datePartial, setDatePartial] = useState(false);
  const [test, setTest] = useState<DbConnectionTestResult | "testing" | null>(null);
  const action = useAction<"submit">();
  /** 鍵を確かめている踏み台（初めてのサーバーで試すのに失敗したとき） */
  const [hostKey, setHostKey] = useState<DbSsh | null>(null);
  const written = url !== "" || datePartial || isFormWritten(form, initial);
  // 書きかけは黙って消さない。保存している・つながるか試している間も閉じない（結果を出す所がなくなる）
  const { ref: dialogRef, ...dialog } = useModalDialog({ onClose, closeOnBackdrop: !written && action.busy === null && test !== "testing" });
  const set: SetPart<ConnectionForm> = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const setSsh: SetPart<SshForm> = (key, value) => setForm((f) => ({ ...f, ssh: { ...f.ssh, [key]: value } }));
  const setPrep: SetPart<PrepForm> = (key, value) => setForm((f) => ({ ...f, prep: { ...f.prep, [key]: value } }));
  const sqlite = isFileDb(form.engine);
  // 共通の接続はどのプロジェクトにも属さないので、SQLite のファイルはフォルダからの場所で指せない（コアも断る）
  const common = useIsCommonProject(projectId);

  const chooseEnvironment = (environment: DbEnvironment) =>
    setForm((f) => (editing ? { ...f, environment } : { ...f, environment, ...DB_ENVIRONMENT_DEFAULTS[environment] }));
  const chooseEngine = (engine: DbEngine) => setForm((f) => ({ ...f, engine, port: f.port || String(DB_DEFAULT_PORTS[engine] ?? "") }));

  const applyUrl = (text: string) => {
    setUrl(text);
    if (!text.trim()) return setUrlError(undefined);
    const parsed = parseDbUrl(text);
    if (!parsed) return setUrlError("読めない形です（postgres:// mysql:// sqlite: などで始まる URL を貼ってください）");
    setUrlError(undefined);
    setForm((f) => ({
      ...f,
      engine: parsed.engine,
      host: parsed.host ?? "",
      port: parsed.port ? String(parsed.port) : "",
      database: parsed.database ?? "",
      username: parsed.username ?? "",
      file_path: parsed.file_path ?? f.file_path,
      password: parsed.password ?? f.password,
      ssl: parsed.ssl?.mode ?? "off",
      ca_path: parsed.ssl?.ca_path ?? "",
      name: f.name || parsed.database || parsed.file_path?.split("/").pop() || parsed.host || "",
    }));
  };

  const runTest = async () => {
    setTest("testing");
    // 手順ノート・次に確かめる日はつながるかに関係しないので送らない
    const { note_path: _memo, check_on: _on, check_note: _note, ...body } = bodyOf(form, editing);
    // 送る中身は try の外で組む（React Compiler は try の中の条件式を扱えない）
    const request = { ...body, ...(editing ? { connection_id: connection.id } : {}), password: form.clearPassword ? null : form.password || undefined };
    const query = { worktree: worktree ?? undefined };
    try {
      setTest(await dbApi("POST /api/projects/:projectId/db-connections/test", { params: { projectId }, query, body: request }));
    } catch (e) {
      setTest({ ok: false, server_version: null, error: errorMessage(e), duration_ms: null });
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const save = (body: ReturnType<typeof bodyOf>) => (editing ? dbApi("PATCH /api/projects/:projectId/db-connections/:connectionId", { ...dbOne(projectId, connection.id), body }) : dbApi("POST /api/projects/:projectId/db-connections", { params: { projectId }, body }));
    // 送れたら閉じる
    const saved = await action.run("submit", async () => {
      const c = await save(bodyOf(form, editing));
      applyConnection(c);
      onSaved?.(c);
    }, { keepBusy: true });
    if (saved) dialog.close();
  };

  return (
    <dialog ref={dialogRef} className="dialog floating app-dialog db-connection-dialog" aria-label={editing ? "DB の接続を編集" : "DB の接続を追加"} {...dialog.dialogProps}>
      <form className="app-dialog-body" onSubmit={(e) => void submit(e)}>
        <ConnectionDialogTitle projectId={projectId} title={editing ? "DB の接続を編集" : "DB の接続を追加"} />
        {!editing && (
          <Field label="接続の URL（貼ると下の欄が埋まります）" help={urlError ? <span className="error">{urlError}</span> : undefined}>
            <input value={url} onChange={(e) => applyUrl(e.target.value)} placeholder="postgres://user:pass@localhost:5432/app" spellCheck={false} />
          </Field>
        )}
        <Field label="名前">
          <input value={form.name} onChange={(e) => set("name", e.target.value)} required maxLength={100} placeholder="開発の DB" />
        </Field>
        <Field label="DB の種類" as="div">
          <EngineTiles value={form.engine} onChange={chooseEngine} />
        </Field>
        {sqlite ? (
          <Field label="ファイル" help={common ? "/ か ~ から始まる場所（共通の接続はどのプロジェクトにも属さないので、フォルダからの場所は使えません）" : "プロジェクトフォルダからの場所（外のファイルは / か ~ から）。ワークツリーでは、その中の同じ場所のファイルを開きます"}>
            <input value={form.file_path} onChange={(e) => set("file_path", e.target.value)} required placeholder={common ? "~/data/app.sqlite3" : "db/development.sqlite3"} spellCheck={false} />
          </Field>
        ) : (
          <>
            <div className="db-connection-row">
              <Field label="ホスト">
                <input value={form.host} onChange={(e) => set("host", e.target.value)} required placeholder="localhost" spellCheck={false} />
              </Field>
              <Field label="ポート">
                <input value={form.port} onChange={(e) => set("port", e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder={String(DB_DEFAULT_PORTS[form.engine] ?? "")} />
              </Field>
            </div>
            <div className="db-connection-row">
              <Field label="DB 名">
                <input value={form.database} onChange={(e) => set("database", e.target.value)} spellCheck={false} />
              </Field>
              <Field label="ユーザー">
                <input value={form.username} onChange={(e) => set("username", e.target.value)} spellCheck={false} autoComplete="off" />
              </Field>
            </div>
            <SecretField
              label="パスワード"
              help={connection?.has_password ? "保存してあります（変えるときだけ入力）。保存した値は画面・AI には出しません" : "この Mac の Kickoff の中だけに保存し、画面・AI には出しません"}
              saved={!!connection?.has_password}
              value={form.password}
              clear={form.clearPassword}
              clearLabel="保存したパスワードを消す"
              onChange={(v) => set("password", v)}
              onClear={(v) => set("clearPassword", v)}
            />
            <ConnectionSslFields form={form} set={set} />
            <ConnectionSshFields projectId={projectId} ssh={form.ssh} hasPassword={!!connection?.has_ssh_password} set={setSsh} />
          </>
        )}
        <Field label="環境" as="div" help="環境ごとに色を付け、本番は初めから読み取り専用にします">
          <Segmented
            className="db-environment-choice"
            label="環境"
            value={form.environment}
            options={DB_ENVIRONMENTS.map((v) => ({ value: v, label: DB_ENVIRONMENT_LABELS[v] }))}
            onChange={chooseEnvironment}
          />
        </Field>
        <CheckField
          label="読み取り専用"
          help="書き込む文を流す前に断り、DB 側でも読み取り専用でつなぎます。SQL のタブの「書き込む」の間だけ外せます"
          checked={form.read_only}
          onChange={(v) => set("read_only", v)}
        />
        {!form.read_only && (
          <Field
            label="書き込む前の確かめ"
            help="SQL のタブで流すとき・テーブルの変更を保存するときに確かめます。危険な文 = DROP・TRUNCATE・ALTER・WHERE のない UPDATE / DELETE・判定できない文"
          >
            <select value={form.write_check} onChange={(e) => set("write_check", e.target.value as DbWriteCheck)}>
              {DB_WRITE_CHECKS.map((v) => (
                <option key={v} value={v}>
                  {DB_WRITE_CHECK_LABELS[v]}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field
          label="チャットの AI に見せるか"
          help="自由に見せる = AI が聞かずに読む / 承認して見せる = AI が SQL を流す前に聞く / 見せない = AI のツールに出さず、AI がコマンド・ファイルで直接つなぐのも断る（うっかりを防ぐもので、変数に分けるなどわざと避ける書き方までは見抜けません）。AI が流せるのは読み取りの 1 文だけ（30 秒まで。承認のカードで延ばせる。100 行を超える結果は手元の CSV に書き出し、AI には場所と頭の 100 行を渡す）"
        >
          <select value={form.ai_access} onChange={(e) => set("ai_access", e.target.value as DbAiAccess)}>
            {DB_AI_ACCESSES.map((v) => (
              <option key={v} value={v}>
                {DB_AI_ACCESS_LABELS[v]}
              </option>
            ))}
          </select>
        </Field>
        {!sqlite && isAiVisible(form) && (
          <div className="db-connection-row">
            <Field label="AI 用のユーザー（任意）" help="AI が SQL を流すときだけ、このユーザーでつなぎます（読み取りの権限だけのユーザーを作っておくと、より安全です）">
              <input value={form.ai_username} onChange={(e) => set("ai_username", e.target.value)} spellCheck={false} autoComplete="off" />
            </Field>
            <SecretField
              label="AI 用のパスワード"
              help={connection?.has_ai_password ? "保存してあります（変えるときだけ入力）" : undefined}
              saved={!!connection?.has_ai_password}
              value={form.ai_password}
              clear={form.clearAiPassword}
              disabled={!form.ai_username.trim()}
              onChange={(v) => set("ai_password", v)}
            />
          </div>
        )}
        {!sqlite && isAiVisible(form) && connection?.has_ai_password && (
          <CheckField label="保存した AI 用のパスワードを消す" checked={form.clearAiPassword} onChange={(v) => set("clearAiPassword", v)} />
        )}
        <ConnectionPrepFields form={form} set={set} setPrep={setPrep} onDatePartial={setDatePartial} />
        <ConnectionNoteField projectId={projectId} value={form.note_path} from={{ engine: form.engine, environment: form.environment, host: form.host.trim() || null }} onChange={(v) => set("note_path", v)} />
        {test && test !== "testing" && (
          <p className={test.ok ? "db-test-result ok" : "db-test-result ng"}>{testResultText(test, sqlite ? null : form.ssl)}</p>
        )}
        {test && test !== "testing" && !test.ok && test.code === DB_SSH_UNKNOWN_HOST && (
          <button type="button" className="btn db-ssh-key-button" data-size="sm" onClick={() => setHostKey(bodyOf(form, editing).ssh ?? null)}>
            サーバーの鍵を確かめる…
          </button>
        )}
        {test && test !== "testing" && !test.ok && test.error && test.code !== DB_SSH_UNKNOWN_HOST && <DbFailureHelp error={test.error} />}
        <ErrorText message={action.error} />
        <DialogActions onCancel={() => dialog.close()} submit={{ label: editing ? "保存" : "追加", busyLabel: "保存中…", busy: action.busy === "submit" }}>
          <button type="button" className="btn" disabled={test === "testing"} onClick={() => void runTest()}>
            {test === "testing" ? "試しています…" : "つながるか試す"}
          </button>
        </DialogActions>
      </form>
      {hostKey && <SshHostKeyDialog projectId={projectId} ssh={hostKey} onAccepted={() => void runTest()} onClose={() => setHostKey(null)} />}
    </dialog>
  );
}
