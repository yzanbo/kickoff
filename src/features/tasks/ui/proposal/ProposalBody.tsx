import { Square, SquareCheck } from "lucide-react";
import { stepsIn } from "@shared/tasks/steps";
import type { TaskDetail, TaskProposal, TaskStep } from "@shared/tasks/types";
import { CheckField } from "@/foundation/ui/kit/Field";
import { Notice } from "@/foundation/ui/kit/Notice";
import { Tag } from "@/foundation/ui/kit/Tag";
import { worktreeLabel } from "@/foundation/ui/workplace/WorktreePicker";
import { useWorktrees } from "@/foundation/ui/workplace/worktreesStore";
import { ChatLabel, TaskNumberChip, TaskStateBadge, useKnownChat } from "@/features/chat/ui";
import { ARCHIVE_CHATS_LABEL, archiveChatsHelp, closingChoicesOf, uncheckedStepsNote } from "@/features/tasks/ui/taskStateModel";
import { editStepLines, restoreMove } from "./proposalModel";
import type { ProposalCardState } from "./useProposalCard";

/** ステップの一覧（最後の行は完了条件。check: チェックの印と、AI がチェックしたものの印を添える） */
function StepList({ steps, check }: { steps: readonly TaskStep[]; check: boolean }) {
  return (
    <ol className="task-proposal-steps">
      {steps.map((step, i) => (
        <li key={step.id} className="task-proposal-step" data-checked={(check && step.checked_at !== null) || undefined}>
          {check && (step.checked_at ? <SquareCheck size={13} aria-label="チェック済み" /> : <Square size={13} className="muted" aria-label="チェックなし" />)}
          <span className="task-proposal-step-text">{step.text}</span>
          {i === steps.length - 1 && <span className="task-proposal-aside muted">完了条件</span>}
          {check && step.checked_by === "ai" && (
            <Tag className="task-proposal-ai" data-tip="AI がチェックしたステップ">
              AI
            </Tag>
          )}
        </li>
      ))}
    </ol>
  );
}

/** 確定したステップを消す・書き換える（いまの文と書き換えたあとの文。もうないステップはその旨） */
function EditBody({ proposal, steps }: { proposal: TaskProposal; steps: readonly TaskStep[] }) {
  const { remove, replace } = editStepLines(proposal, steps);
  const gone = (id: number) => <span className="muted">ID {id} のステップはもうありません</span>;
  return (
    <>
      {remove.length > 0 && (
        <div className="task-proposal-group">
          <span className="task-proposal-label muted">消す</span>
          <ul className="task-proposal-steps">
            {remove.map((line) => (
              <li key={line.id} className="task-proposal-step">
                {line.text === null ? gone(line.id) : <span className="task-proposal-step-text task-proposal-removed">{line.text}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {replace.length > 0 && (
        <div className="task-proposal-group">
          <span className="task-proposal-label muted">書き換える</span>
          <ul className="task-proposal-steps">
            {replace.map((line) => (
              <li key={line.id} className="task-proposal-step task-proposal-replace">
                {line.before === null ? gone(line.id) : <span className="task-proposal-removed">{line.before}</span>}
                <span className="task-proposal-step-text">→ {line.after}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** つなぎ替える（どのチャットを、いまのタスクからこのタスクへ） */
function RelinkBody({ projectId, chatId, to }: { projectId: number; chatId: number; to: number | null }) {
  const chat = useKnownChat(chatId, { fetch: true });
  if (!chat) return null;
  const from = chat.task && chat.task.number !== to ? chat.task.number : null;
  return (
    <p className="task-proposal-text task-proposal-relink">
      <span className="task-proposal-chat">
        <ChatLabel chat={chat} />
      </span>
      {from !== null && <TaskNumberChip className="task-number-chip" projectId={projectId} number={from} />}
      {from !== null && "から"}
      {to !== null && <TaskNumberChip className="task-number-chip" projectId={projectId} number={to} />}
      {to !== null && "へ"}
    </p>
  );
}

/** 種類ごとの中身（タスクの確かめはタスクの 1 件が届いてから。取消の理由の欄と、完了・取消に添えるものはカードが出す） */
export function ProposalBody({ proposal: p, detail }: { proposal: TaskProposal; detail: TaskDetail | null }) {
  const payload = p.payload;
  if (payload.kind === "relink_chat") return <RelinkBody projectId={p.project_id} chatId={payload.chat_id} to={p.task_number} />;
  if (payload.kind === "candidate_done") return <p className="task-proposal-text muted">番号もフォルダも作らずに、候補を完了にします。</p>;
  if (!detail) return null;
  // 確定・完了の確かめで見せるのは、いまの回の実行のリスト
  const runSteps = stepsIn(detail.steps, detail.task.round, "run");
  switch (payload.kind) {
    case "confirm_steps":
      return (
        <>
          <p className="task-proposal-text muted">実行のステップを確定して実行待ちにします（確定したあと、AI はステップを足すだけになります）。</p>
          <StepList steps={runSteps} check={false} />
        </>
      );
    case "edit_steps":
      return <EditBody proposal={p} steps={detail.steps} />;
    case "done": {
      const note = uncheckedStepsNote(detail.task);
      return (
        <>
          <StepList steps={runSteps} check />
          {note && (
            <Notice look="boxed" className="task-proposal-warn" role="status">
              {note}
            </Notice>
          )}
        </>
      );
    }
    case "restore": {
      const move = restoreMove(detail.task);
      if (!move) return null;
      return (
        <p className="task-proposal-text">
          <TaskStateBadge state={move.from} /> → <TaskStateBadge state={move.to} />
          {move.from === "cancelled" && <span className="muted">（ステップは確定前に戻ります）</span>}
        </p>
      );
    }
    default:
      return null;
  }
}

/** 完了・取消に添えるもの: 「つないだチャットもアーカイブする」（はじめは外れている）と、残っているワークツリーごとの［ワークツリーを消す…］ */
export function ClosingOptions({ s, detail, projectId }: { s: ProposalCardState; detail: TaskDetail; projectId: number }) {
  const { openChats: open, worktrees } = closingChoicesOf(detail.chats, useWorktrees(projectId));
  if (open === 0 && worktrees.length === 0) return null;
  return (
    <div className="task-proposal-options">
      {open > 0 && (
        <CheckField
          label={ARCHIVE_CHATS_LABEL}
          help={archiveChatsHelp(open)}
          checked={s.archive}
          disabled={s.busy}
          onChange={s.setArchive}
        />
      )}
      {worktrees.length > 0 && (
        <div className="task-proposal-worktrees">
          {worktrees.map((w) => (
            <button key={w.path} type="button" className="btn" data-size="sm" disabled={s.removing(w)} onClick={() => s.removeWorktree(w)}>
              ワークツリー「{worktreeLabel(w)}」を消す…
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
