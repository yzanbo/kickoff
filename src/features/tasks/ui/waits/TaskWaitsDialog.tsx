import "./TaskWaitsDialog.css";
import { useRef, useState, type KeyboardEvent } from "react";
import { formatTaskNumber, isClosedState, taskTitle } from "@shared/chat/chatTask";
import type { TaskSummary } from "@shared/tasks/types";
import { TASK_WAIT_REASON_MAX, type TaskWait } from "@shared/tasks/waits";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { Dialog } from "@/foundation/ui/kit/Dialog";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { pickerKeys } from "@/foundation/ui/kit/keys";
import { openDialog } from "@/foundation/ui/kit/openDialog";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { TaskStateBadge } from "@/features/chat/ui";
import { reloadTaskBoard, useTaskBoard } from "@/features/tasks/ui/stores";
import { useLostWaits } from "./lostWaits";
import { saveTaskWaits } from "./waitActions";
import { initialForm, isUnchanged, openedWaitsOf, repickBlock, toggled, waitCandidatesOf, waitEdgesOf, waitsBodyOf, waitsNowOf, withoutGone, type WaitCandidate, type WaitsForm } from "./waitsDialogModel";

/** 完了待ちを付ける・直すダイアログを開く（removed = はじめから外しておく待ち。保存するまでは外れない） */
export const openTaskWaits = (projectId: number, task: TaskSummary, removed: readonly number[] = []): void =>
  openDialog((close) => <TaskWaitsDialog projectId={projectId} task={task} removed={removed} onClose={close} />);

/** もう付いている相手の行（完了・取消・見つからない相手も選んだまま出し、外せる。理由は相手ごとに直せる） */
function OpenedRow({ wait, form, block, closed, onChange }: { wait: TaskWait; form: WaitsForm; block: string | null; closed: boolean; onChange: (form: WaitsForm) => void }) {
  const kept = !form.removed.includes(wait.id);
  const number = formatTaskNumber(wait.number);
  return (
    <li className="task-waits-opened">
      <label className="check task-waits-row">
        <input type="checkbox" checked={kept} disabled={!kept && block !== null} onChange={() => onChange({ ...form, removed: toggled(form.removed, wait.id) })} />
        <span className="task-waits-number muted">{number}</span>
        <span className="task-waits-name">{wait.name ?? "見つかりません"}</span>
        {wait.state !== null && <TaskStateBadge state={wait.state} />}
      </label>
      {!kept && <span className="task-waits-note muted small">{block === null ? "保存すると外れます" : `保存すると外れます（選び直せません: ${block}）`}</span>}
      {kept && !closed && (
        <input
          type="text"
          className="task-waits-reason"
          aria-label={`${number} を待つ理由`}
          placeholder="待つ理由（省けます）"
          maxLength={TASK_WAIT_REASON_MAX}
          value={form.reasons[wait.id] ?? wait.reason ?? ""}
          onChange={(e) => onChange({ ...form, reasons: { ...form.reasons, [wait.id]: e.target.value } })}
        />
      )}
    </li>
  );
}

/** 開いている間に、ほか（AI・別のウィンドウ）で外された待ちの行（もうないので、外す・理由を直すはできない。また待つなら候補から選ぶ） */
function LostRow({ wait }: { wait: TaskWait }) {
  return (
    <li className="task-waits-opened">
      <label className="check task-waits-row" data-disabled>
        <input type="checkbox" checked={false} disabled readOnly />
        <span className="task-waits-number muted">{formatTaskNumber(wait.number)}</span>
        <span className="task-waits-name">{wait.name ?? "見つかりません"}</span>
      </label>
      <span className="task-waits-note muted small">ほかで外されました</span>
    </li>
  );
}

/** 候補の行（選べないタスクは、理由を添えて押せなくする） */
function CandidateRow({ item, checked, onToggle }: { item: WaitCandidate; checked: boolean; onToggle: () => void }) {
  // 選んだあとで選べなくなった（ほかで完了したなど）ときも、選びを外せるように押せるまま残す
  const disabled = item.block !== null && !checked;
  return (
    <li>
      <label className="check task-waits-row" data-disabled={disabled || undefined}>
        <input type="checkbox" checked={checked} disabled={disabled} onChange={onToggle} />
        <span className="task-waits-number muted">{formatTaskNumber(item.task.number)}</span>
        <span className="task-waits-name">
          {item.task.name}
          {item.block !== null && <span className="muted small">{item.block}</span>}
        </span>
        <TaskStateBadge state={item.task.state} />
      </label>
    </li>
  );
}

/** 待つ相手を探して選ぶ欄と、新しい相手の共通の理由 */
function CandidatePicker({ projectId, number, kept, form, onChange }: { projectId: number; number: number; kept: readonly TaskWait[]; form: WaitsForm; onChange: (form: WaitsForm) => void }) {
  const board = useTaskBoard(projectId);
  const [query, setQuery] = useState("");
  const { shown, closedHidden } = waitCandidatesOf(board.data?.tasks ?? [], number, kept, query, form.picked);
  const searching = query.trim() !== "";
  const toggle = (target: number) => onChange({ ...form, picked: toggled(form.picked, target) });
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!matchKeyOf(e, pickerKeys.pick)) return;
    // 探している途中の Enter でダイアログを保存しない。探していれば、選べる先頭の 1 件を選ぶ
    e.preventDefault();
    const first = searching ? shown.find((c) => c.block === null) : undefined;
    if (first) toggle(first.task.number);
  };
  return (
    <>
      <SearchField autoFocus value={query} onChange={setQuery} onKeyDown={onKeyDown} placeholder="番号・名前で探す" label="待つ相手を探す" />
      {board.data ? (
        <ul className="task-waits-list" aria-label="待つ相手の候補">
          {shown.map((item) => (
            <CandidateRow key={item.task.number} item={item} checked={form.picked.includes(item.task.number)} onToggle={() => toggle(item.task.number)} />
          ))}
          {shown.length === 0 && <li className="task-waits-note muted small">{searching ? "合うタスクはありません" : "進めているタスクはありません"}</li>}
          {closedHidden > 0 && <li className="task-waits-note muted small">完了・取消の {closedHidden} 件は、探すと出ます（選べません）</li>}
        </ul>
      ) : board.error ? (
        <ErrorText message={board.error} onRetry={() => reloadTaskBoard(projectId)} />
      ) : (
        <p className="muted small">読み込み中…</p>
      )}
      {form.picked.length > 0 && (
        <label className="field">
          <span className="field-label">{form.picked.map(formatTaskNumber).join("・")} を待つ理由（省けます）</span>
          <input type="text" maxLength={TASK_WAIT_REASON_MAX} value={form.reason} onChange={(e) => onChange({ ...form, reason: e.target.value })} />
        </label>
      )}
    </>
  );
}

/**
 * 完了待ちのダイアログ。開いたときの待ちを覚え、保存ではその覚えといまの選びの差だけを送る（開いている間にほかで付いた相手・外された待ちには触らない）。
 * 待つ側が完了・取消なら、外すことだけができる。断られたら、理由を出して開いたままにする
 */
function TaskWaitsDialog({ projectId, task, removed, onClose }: { projectId: number; task: TaskSummary; removed: readonly number[]; onClose: () => void }) {
  const board = useTaskBoard(projectId);
  const [opened] = useState(task.waits);
  const [written, setForm] = useState(() => initialForm(removed));
  const action = useAction<"save">();
  const ref = useRef<HTMLDialogElement>(null);
  const tasks = board.data?.tasks ?? [];
  const now = waitsNowOf(tasks, task.number, opened);
  const gone = useLostWaits(opened.map((w) => w.id), now, board);
  const { kept, lost } = openedWaitsOf(opened, gone);
  const form = board.data ? withoutGone(written, tasks, now) : written;
  const closed = isClosedState(tasks.find((t) => t.number === task.number)?.state ?? task.state);
  const edges = waitEdgesOf(tasks);
  const body = waitsBodyOf(kept, form, closed);
  const close = () => ref.current?.close();
  const submit = () => {
    if (action.busy !== null) return;
    if (isUnchanged(body)) return close();
    void action.run("save", () => saveTaskWaits(projectId, task.number, body), { keepBusy: true }).then((ok) => ok && close());
  };
  return (
    <Dialog
      title={`「${taskTitle(task)}」の完了待ち`}
      size={520}
      dialogRef={ref}
      closeOnBackdrop={false}
      onClose={onClose}
      onSubmit={submit}
      actions={
        <>
          <ErrorText message={action.error} />
          <DialogActions onCancel={close} submit={{ label: "保存", busyLabel: "保存しています…", busy: action.busy !== null, disabled: isUnchanged(body) }} />
        </>
      }
    >
      <p className="app-dialog-message">{closed ? "完了・取消のタスクでは、外すことだけができます。" : "選んだタスクの完了を待つ印を付けます。このタスクの状態は変わりません。"}</p>
      {opened.length > 0 && (
        <ul className="task-waits-list" aria-label="いま待っている相手">
          {kept.map((wait) => (
            <OpenedRow key={wait.id} wait={wait} form={form} block={repickBlock(task.number, wait, edges)} closed={closed} onChange={setForm} />
          ))}
          {lost.map((wait) => (
            <LostRow key={wait.id} wait={wait} />
          ))}
        </ul>
      )}
      {!closed && <CandidatePicker projectId={projectId} number={task.number} kept={kept} form={form} onChange={setForm} />}
    </Dialog>
  );
}
