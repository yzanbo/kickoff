import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { TaskDetail } from "@shared/tasks/types";
import { Notice } from "@/foundation/ui/kit/Notice";
import { Popover, usePopover } from "@/foundation/ui/kit/Popover";
import { ChatLabel, ChatStateMark, useChatStates } from "@/features/chat/ui";
import { TaskChatAiField } from "./TaskChatAiField";
import { TaskPromptField, TaskStartCard, TaskStartFrame } from "./TaskStartFrame";
import { taskWorktreeLabel } from "./taskStartModel";
import { useTaskReviewFix, type TaskReviewFixState } from "./useTaskReviewFix";

/**
 * 実装後レビュー確認で選んだ未対応の指摘を直すボタンとポップオーバー。中身は「実行する」などと同じ組み立て:
 * 先頭の説明 →［どのチャットで］の枠（頼む先のチャット・頼むチャットの AI・頼む文）→［修正先の作業場所］の枠 → 下に固定した始めるボタン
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
  const f = useTaskReviewFix(projectId, detail, selectedIds);
  const close = () => {
    pop.close();
    f.closed();
  };
  const submit = () =>
    f.submit(() => {
      onStarted();
      close();
    });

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
        <Popover anchor={anchor} align="end" label="レビュー指摘を直す" title="レビュー指摘を直す" className="task-start-pop" dismissable={!f.starting} onClose={close}>
          <TaskStartFrame submitLabel={f.submitLabel} canSubmit={f.canSubmit} error={f.error} onSubmit={submit}>
            <p className="muted small">選んだ {selectedIds.length} 件の指摘だけを修正します（実装の回と確定済みステップは変わりません）。</p>
            <TaskStartCard>
              <FixTargetField f={f} />
              <TaskChatAiField ai={f.ai} />
              <TaskPromptField rows={6} value={f.text} onChange={f.setText} onSubmit={submit} />
            </TaskStartCard>
            <FixPlaceCard f={f} />
          </TaskStartFrame>
        </Popover>
      )}
    </>
  );
}

/** どのチャットで: 直結チャットと新しいチャット。既存のチャットの作業場所の知らせは、選んだ行のすぐ下に出す（どのチャットの話か分かるように） */
function FixTargetField({ f }: { f: TaskReviewFixState }) {
  const { stateOf } = useChatStates();
  return (
    <fieldset className="task-start-field">
      <legend className="field-label">どのチャットで</legend>
      {f.chats.map((c, i) => (
        <div key={c.id} className="task-start-row">
          <label className="check">
            <input type="radio" name="task-fix-target" checked={f.target === c.id} onChange={() => f.pickTarget(c.id)} />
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
          {f.target === c.id && f.chatNotice && (
            <Notice look="boxed" className="task-start-notice task-start-row-notice" role="status">
              {f.chatNotice}
            </Notice>
          )}
        </div>
      ))}
      <label className="check">
        <input type="radio" name="task-fix-target" checked={f.target === "new"} onChange={() => f.pickTarget("new")} />
        <span>新しいチャットで始める</span>
      </label>
    </fieldset>
  );
}

/**
 * ［修正先の作業場所］の枠。作業場所を読み込んでいる間は、選んだチャットに関わらず「確認しています」の知らせだけを出す（読み終わって消える枠を一瞬見せず、
 * 既存のチャットを選んでいても、まだ頼めない理由が分かるように）。読み終わったら、新しいチャットで選ぶものがあるときだけ枠を出す
 */
function FixPlaceCard({ f }: { f: TaskReviewFixState }) {
  const { wpState } = f;
  if (wpState.loading) {
    return (
      <Notice look="boxed" className="task-start-notice" role="status">
        作業場所を確認しています…
      </Notice>
    );
  }
  if (f.target !== "new" || (wpState.availableWorktrees.length === 0 && wpState.notice === null)) return null;
  return (
    <TaskStartCard>
      <fieldset className="task-start-field">
        <legend className="field-label">修正先の作業場所</legend>
        {wpState.notice && (
          <Notice look="boxed" className="task-start-notice" role="status">
            {wpState.notice}
          </Notice>
        )}
        {wpState.availableWorktrees.map((w) => (
          <label key={w.path} className="check">
            <input type="radio" name="task-fix-place" checked={f.selectedPlace === w.path} onChange={() => f.pickPlace(w.path)} />
            <span className="task-start-choice">
              <span>{wpState.reviewed.kind === "worktree" && wpState.reviewed.worktree.path === w.path ? "レビュー時のワークツリー" : "ワークツリー"}</span>
              <span className="muted small">{taskWorktreeLabel(w)}</span>
            </span>
          </label>
        ))}
        <label className="check">
          <input type="radio" name="task-fix-place" checked={f.selectedPlace === "main"} onChange={() => f.pickPlace("main")} />
          <span>本体</span>
        </label>
      </fieldset>
    </TaskStartCard>
  );
}
