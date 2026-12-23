import "./RefAddButton.css";
import { useState } from "react";
import { Plus } from "lucide-react";
import { chatTargetChoices } from "@shared/projects/order";
import { TASK_REF_KIND_LABELS, TASK_REF_KINDS, TASK_REF_TARGET_MAX, TASK_TEXT_MAX, type TaskRefKind } from "@shared/tasks/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Field } from "@/foundation/ui/kit/Field";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Popover, usePopover } from "@/foundation/ui/kit/Popover";
import { useProjectGroups, useProjects } from "@/features/projects/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { REF_TARGET_HINTS, taskTargetInput } from "@/features/tasks/ui/refModel";
import { putTaskDetail } from "@/features/tasks/ui/stores";

/**
 * 参考資料の「＋」: 種類・先・なぜ参考かのメモを書いて足す（先の書き方はコアが確かめ、合わなければ理由を欄の下に出す）。
 * タスクはほかのプロジェクト（共通を含む）のものも選べる（並びは新しいチャットの作成先と同じ。初めはこのタスクのプロジェクト）
 */
export function RefAddButton({ projectId, number }: { projectId: number; number: number }) {
  // 中の ref は分けて受ける（オブジェクトのまま pop.anchor を ref に渡すと React Compiler が外す）
  const { anchor, ...pop } = usePopover();
  const [kind, setKind] = useState<TaskRefKind>("note");
  const [target, setTarget] = useState("");
  const [memo, setMemo] = useState("");
  const [taskProject, setTaskProject] = useState(projectId);
  const { projects } = useProjects();
  const { layout } = useProjectGroups();
  const choices = chatTargetChoices(projects, layout, projectId);
  const { run, busy, error } = useAction();
  const submit = () =>
    void run("add", async () => {
      const to = kind === "task" ? taskTargetInput(taskProject, projectId, target) : target.trim();
      putTaskDetail(projectId, await tasksApi("POST /api/projects/:projectId/tasks/:number/refs", { params: { projectId, number }, body: { kind, target: to, memo: memo.trim() || null } }));
      setTarget("");
      setMemo("");
      pop.close();
    });
  return (
    <>
      <IconButton ref={anchor} icon={Plus} size="sm" iconSize={13} label="参考資料を足す" aria-expanded={pop.open} onClick={pop.toggle} />
      {pop.open && (
        <Popover anchor={anchor} align="end" label="参考資料を足す" title="参考資料を足す" className="task-ref-form" onClose={pop.close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <Field label="種類">
              <select value={kind} onChange={(e) => setKind(e.target.value as TaskRefKind)}>
                {TASK_REF_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {TASK_REF_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </Field>
            {kind === "task" && (
              <Field label="プロジェクト">
                <select value={String(taskProject)} onChange={(e) => setTaskProject(Number(e.target.value))}>
                  {choices.values.map((v) => (
                    <option key={v} value={v}>
                      {choices.labels[v]}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="先">
              <input type="text" value={target} maxLength={TASK_REF_TARGET_MAX} placeholder={REF_TARGET_HINTS[kind]} spellCheck={false} onChange={(e) => setTarget(e.target.value)} />
            </Field>
            <Field label="なぜ参考か（なくてもよい）">
              <input type="text" value={memo} maxLength={TASK_TEXT_MAX} onChange={(e) => setMemo(e.target.value)} />
            </Field>
            <ErrorText message={error} />
            <div className="task-ref-form-actions">
              <button type="submit" className="btn btn-primary" data-size="sm" disabled={busy !== null || target.trim() === ""}>
                足す
              </button>
            </div>
          </form>
        </Popover>
      )}
    </>
  );
}
