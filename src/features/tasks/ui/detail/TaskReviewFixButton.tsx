import { useState } from "react";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import { renderTaskPrompt } from "@shared/tasks/prompts";
import type { TaskDetail } from "@shared/tasks/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Field } from "@/foundation/ui/kit/Field";
import { Notice } from "@/foundation/ui/kit/Notice";
import { Popover, usePopover } from "@/foundation/ui/kit/Popover";
import { useWorktrees } from "@/foundation/ui/workplace/worktreesStore";
import { ChatLabel, ChatStateMark, useChatStates } from "@/features/chat/ui";
import { useTaskPrompts } from "@/features/tasks/ui/stores";
import { startInChat, startInNewChat } from "./startTask";
import { TaskChatAiField } from "./TaskChatAiField";
import { fixChatWorkplaceNoticeOf, fixTargetOf, fixWorkplaceStateOf } from "./taskReviewsModel";
import { startButtonLabel, startChatsOf, taskBranchName, taskWorktreeLabel, type StartTarget } from "./taskStartModel";
import { useTaskChatAiOptions } from "./useTaskChatAiOptions";

/**
 * 確認待ちで選んだ未対応の指摘を直すボタンとポップオーバー。
 * レビュー時の作業場所を既定にし、使えない・不明な場合は利用者が修正先を選んでから開始する
 */
export function TaskReviewFixButton({
  projectId,
  detail,
  selectedIds,
  onStarted,
}: {
  projectId: number;
  detail: TaskDetail;
  selectedIds: readonly number[];
  onStarted: () => void;
}) {
  const { anchor, ...pop } = usePopover();
  const { task } = detail;
  const worktrees = useWorktrees(projectId);
  const prompts = useTaskPrompts(projectId);
  const { stateOf } = useChatStates();
  const action = useAction<"fix">();
  const [pickedTarget, setPickedTarget] = useState<StartTarget | null>(null);
  const [pickedPlace, setPickedPlace] = useState<string | null>(null);
  const [editedText, setEditedText] = useState<string | null>(null);

  const chats = startChatsOf(detail.chats);
  const wpState = fixWorkplaceStateOf(detail.reviews, worktrees);
  const target = fixTargetOf(pickedTarget, chats, wpState);
  const chat = target === "new" ? null : (chats.find((c) => c.id === target) ?? null);
  const busy = chat?.status === "running";
  const ai = useTaskChatAiOptions({ projectId, chat });
  const chatNotice = target === "new" ? null : fixChatWorkplaceNoticeOf(chat, wpState);
  const selectedPlace = pickedPlace ?? wpState.defaultPath;
  const hasGitWorkplace = (worktrees?.length ?? 0) > 0;
  const initialBranch = taskBranchName(task.number, worktrees?.map((w) => w.branch) ?? []);
  const template = prompts.data?.find((p) => p.kind === "review_fix")?.text;
  const text = editedText ?? (template === undefined ? "" : renderTaskPrompt(template, task));
  const needsWorkplaceChoice = target === "new" && selectedPlace === null;
  const canSubmit = selectedIds.length > 0 && text.trim() !== "" && !wpState.loading && !needsWorkplaceChoice && action.busy === null;

  const close = () => {
    pop.close();
    action.reset();
  };

  const submit = () => {
    if (!canSubmit) return;
    const body = text.trim();
    const ids = [...selectedIds];
    void action.run("fix", async () => {
      const ok =
        target === "new"
          ? await startInNewChat(
              projectId,
              task,
              body,
              { branch: null, worktreePath: selectedPlace && selectedPlace !== "main" ? selectedPlace : null },
              { hasGitWorkplace, initialBranch },
              { fixFindingIds: ids, provider: ai.provider, options: ai.optionsPatch },
            )
          : chat !== null && (await startInChat(projectId, task, chat, body, null, { fixFindingIds: ids, options: ai.optionsPatch }));
      if (!ok) return;
      ai.reset();
      setEditedText(null);
      setPickedPlace(null);
      setPickedTarget(null);
      onStarted();
      close();
    });
  };

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="btn btn-primary"
        data-size="xs"
        disabled={selectedIds.length === 0}
        data-tip={selectedIds.length === 0 ? "修正する未対応の指摘を選んでください" : undefined}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        onClick={pop.toggle}
      >
        レビュー指摘を直す{selectedIds.length > 0 ? `（${selectedIds.length} 件）` : ""}
      </button>
      {pop.open && (
        <Popover anchor={anchor} align="end" label="レビュー指摘を直す" title="レビュー指摘を直す" className="task-start-pop" dismissable={action.busy === null} onClose={close}>
          <form
            className="task-start-form"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <p className="muted small">選んだ {selectedIds.length} 件の指摘だけを修正します（実装の回と確定済みステップは変わりません）。</p>
            <fieldset className="task-start-field">
              <legend className="field-label">どのチャットで</legend>
              {chats.map((c, i) => (
                <label key={c.id} className="check">
                  <input type="radio" name="task-fix-target" checked={target === c.id} onChange={() => setPickedTarget(c.id)} />
                  <span className="task-start-choice">
                    <span className="task-start-chat">
                      <ChatStateMark chat={c} />
                      <span className="task-start-chat-name">
                        <ChatLabel chat={c} />
                      </span>
                    </span>
                    <span className="muted small">
                      {i === 0 && "いちばん最近 · "}
                      {STATE_LOOKS[stateOf(c)].label}
                    </span>
                  </span>
                </label>
              ))}
              <label className="check">
                <input type="radio" name="task-fix-target" checked={target === "new"} onChange={() => setPickedTarget("new")} />
                <span>新しいチャットで始める</span>
              </label>
            </fieldset>
            {chatNotice && (
              <Notice look="boxed" className="task-review-wp-notice" role="status">
                {chatNotice}
              </Notice>
            )}
            {target === "new" && wpState.loading && (
              <Notice look="boxed" className="task-review-wp-notice" role="status">
                作業場所を確認しています…
              </Notice>
            )}
            {target === "new" && !wpState.loading && (wpState.availableWorktrees.length > 0 || wpState.notice !== null) && (
              <fieldset className="task-start-field">
                <legend className="field-label">修正先の作業場所</legend>
                {wpState.notice && (
                  <Notice look="boxed" className="task-review-wp-notice" role="status">
                    {wpState.notice}
                  </Notice>
                )}
                {wpState.availableWorktrees.map((w) => (
                  <label key={w.path} className="check">
                    <input type="radio" name="task-fix-place" checked={selectedPlace === w.path} onChange={() => setPickedPlace(w.path)} />
                    <span className="task-start-choice">
                      <span>{wpState.reviewed.kind === "worktree" && wpState.reviewed.worktree.path === w.path ? "レビュー時のワークツリー" : "ワークツリー"}</span>
                      <span className="muted small">{taskWorktreeLabel(w)}</span>
                    </span>
                  </label>
                ))}
                <label className="check">
                  <input type="radio" name="task-fix-place" checked={selectedPlace === "main"} onChange={() => setPickedPlace("main")} />
                  <span>本体</span>
                </label>
              </fieldset>
            )}
            <TaskChatAiField ai={ai} />
            <Field label="頼む文">
              <textarea rows={6} autoFocus value={text} onChange={(e) => setEditedText(e.target.value)} />
            </Field>
            <ErrorText message={action.error ?? prompts.error} />
            <div className="task-start-actions">
              <button type="submit" className="btn btn-primary" data-size="sm" disabled={!canSubmit}>
                {action.busy !== null ? "始めています…" : startButtonLabel(busy)}
              </button>
            </div>
          </form>
        </Popover>
      )}
    </>
  );
}
