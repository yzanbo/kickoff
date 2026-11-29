import "./NewIssueDialog.css";
import { useEffect, useRef, useState } from "react";
import { writeSetting } from "@/foundation/ui/storage";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useFieldMemory } from "@/foundation/ui/hooks/useFieldMemory";
import { storage } from "./storage";
import { X } from "lucide-react";
import { githubApi } from "@/features/github/ui/api/github";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useModalDialog } from "@/foundation/ui/hooks/useModalDialog";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { openDialog } from "@/foundation/ui/kit/openDialog";
import { useGitHubConnection } from "./GitHubConnectionGate";
import { GitHubLabelPicker } from "./GitHubLabelPicker";
import { GitHubMarkdownField } from "./GitHubMarkdownField";

/** 新しい issue のダイアログを開く（body は初めに入れておく本文。ノート・チャットの「issue にする」は選んだ文か全体） */
export const openNewIssue = (projectId: number, opts: { body?: string; onCreated?: (number: number) => void } = {}) =>
  openDialog((close) => <NewIssueDialog projectId={projectId} initialBody={opts.body ?? ""} onCreated={opts.onCreated} onClose={close} />);

/**
 * 新しい issue（GitHub タブの「新しい issue」と、ノート・チャットの発言の右クリックの「issue にする」から）:
 * 題名・本文（Markdown。書く｜プレビュー）・ラベル・担当を決めて、プロジェクトの連携先に作る。「issue にする」は選んだ文か全体を本文に入れておき、作る前に直せる。
 * 作ったら onCreated（GitHub タブはその issue を開く）。連携先が使えなければ、その理由を出して作らせない。
 * 題名と本文の書きかけはプロジェクトごとに残し（閉じずに画面ごと外れた・開き直したときに戻す）、作った・やめた（閉じた）ら消す
 */
export function NewIssueDialog({ projectId, initialBody, onCreated, onClose }: { projectId: number; initialBody: string; onCreated?: (number: number) => void; onClose: () => void }) {
  const { ref: dialogRef, ...dialog } = useModalDialog({ closeOnBackdrop: false });
  const connection = useGitHubConnection(projectId);
  const [title, setTitle] = useSetting(storage.settings.newIssueTitle(projectId));
  const [body, setBody] = useSetting(storage.settings.newIssueBody(projectId));
  // 「issue にする」で渡された文は、残っていた書きかけの後ろに足す（開いたときに 1 回だけ）
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !initialBody) return;
    seeded.current = true;
    setBody(body.trim() ? `${body.replace(/\s+$/, "")}\n\n${initialBody}` : initialBody);
  }, [initialBody, body, setBody]);
  const titleRef = useRef<HTMLInputElement>(null);
  useFieldMemory(`issue:${projectId}:title`, titleRef);
  /** 閉じたら（作った・やめた・Esc）書きかけを残さない */
  const closed = () => {
    writeSetting(storage.settings.newIssueTitle(projectId), "");
    writeSetting(storage.settings.newIssueBody(projectId), "");
    onClose();
  };
  const [labels, setLabels] = useState<string[]>([]);
  const [assignees, setAssignees] = useState<string[]>([]);
  const action = useAction();
  const reason = connection.data?.reason ?? null;
  const ready = connection.data !== undefined && reason === null;

  const submit = () =>
    ready &&
    title.trim() &&
    void action.run(
      "create",
      async () => {
        const created = await githubApi.githubCreateIssue(projectId, { title: title.trim(), body, labels, assignees });
        dialog.close();
        onCreated?.(created.number);
      },
      { keepBusy: true },
    );

  const chips = (names: string[], remove: (name: string) => void, what: string) =>
    names.map((n) => (
      <span key={n} className="github-picked-chip">
        {n}
        <button type="button" className="github-picked-remove" aria-label={`${what}「${n}」を外す`} onClick={() => remove(n)}>
          <X size={11} aria-hidden />
        </button>
      </span>
    ));

  return (
    <dialog ref={dialogRef} className="dialog floating app-dialog github-new-issue" onClose={closed}>
      <form
        className="app-dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <h2 className="app-dialog-title">新しい issue{connection.data?.repo ? <span className="muted small">（{connection.data.repo}）</span> : null}</h2>
        {reason && <ErrorText message={reason} />}
        <label className="field">
          <span className="field-label">題名</span>
          <input ref={titleRef} type="text" value={title} autoFocus placeholder="何が起きているか・やりたいこと" onChange={(e) => setTitle(e.target.value)} maxLength={256} />
        </label>
        <div className="field">
          <span className="field-label">本文</span>
          <GitHubMarkdownField value={body} onChange={setBody} memoryKey={`issue:${projectId}:body`} label="本文" placeholder="詳しいこと（Markdown）" onSubmit={submit} minRows={8} />
        </div>
        <div className="github-new-issue-pickers">
          <GitHubLabelPicker projectId={projectId} selected={labels} onCommit={setLabels} disabled={!ready} />
          {chips(labels, (n) => setLabels(labels.filter((x) => x !== n)), "ラベル")}
          <GitHubLabelPicker projectId={projectId} kind="assignees" selected={assignees} onCommit={setAssignees} disabled={!ready} />
          {chips(assignees, (n) => setAssignees(assignees.filter((x) => x !== n)), "担当")}
        </div>
        <ErrorText message={action.error} />
        <DialogActions onCancel={() => dialog.close()} submit={{ label: "issue を作る", busyLabel: "作っています…", busy: action.busy !== null, disabled: !ready || !title.trim() }} />
      </form>
    </dialog>
  );
}
