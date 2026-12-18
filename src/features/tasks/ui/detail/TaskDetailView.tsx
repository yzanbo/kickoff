import "./TaskDetail.css";
import { ArrowLeft, SearchX } from "lucide-react";
import { formatTaskNumber } from "@shared/chat/chatTask";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { reloadTaskDetail, useTaskDetail } from "@/features/tasks/ui/stores";
import type { TaskNav } from "@/features/tasks/ui/taskNav";
import { TaskChats } from "./TaskChats";
import { TaskCleanupNotice } from "./TaskCleanupNotice";
import { TaskFiles } from "./TaskFiles";
import { TaskGitHubLinks } from "./TaskGitHubLinks";
import { TaskHeader } from "./TaskHeader";
import { TaskHistory } from "./TaskHistory";
import { CancelReason, TaskNotices } from "./TaskNotices";
import { TaskProposals } from "./TaskProposals";
import { TaskRefs } from "./TaskRefs";
import { TaskReviewFile } from "./TaskReviewFile";
import { TaskReviews } from "./TaskReviews";
import { TaskStartButtons } from "./TaskStartButton";
import type { StepDraftsController } from "./stepDrafts";
import { TaskSteps } from "./TaskSteps";

/**
 * 1 件の画面（一覧と同じ欄に出す）: 見出し（戻る・番号と名前・状態）・頼むボタン（状態ごと。startButtons.ts）・取消の理由・知らせ（片付けの知らせ・実装後レビュー確認はレビューのファイル）・
 * AI の確かめ・ファイル・参考資料・チャット・ステップ・記録（ツールパネルと別ウィンドウで同じ並び）。
 * 読めなければ（消したタスクなど）理由と一覧へ戻るボタン
 */
export function TaskDetailView({ nav, number, stepDrafts }: { nav: TaskNav; number: number; stepDrafts: StepDraftsController }) {
  const { data, error } = useTaskDetail(nav.projectId, number);
  if (!data) {
    return (
      <div className="task-detail">
        <div className="task-detail-bar">
          <IconButton icon={ArrowLeft} label="一覧へ戻る" onClick={nav.back} />
          <span className="muted">{formatTaskNumber(number)}</span>
        </div>
        {error && (
          <EmptyState
            icon={SearchX}
            title="タスクを開けませんでした"
            actions={
              <>
                <button type="button" className="btn" data-size="sm" onClick={nav.back}>
                  一覧へ戻る
                </button>
                <button type="button" className="btn" data-size="sm" onClick={() => reloadTaskDetail(nav.projectId, number)}>
                  もう一度読む
                </button>
              </>
            }
          >
            {error}
          </EmptyState>
        )}
      </div>
    );
  }
  const { task } = data;
  return (
    <div className="task-detail">
      <TaskHeader nav={nav} task={task} />
      <TaskStartButtons projectId={nav.projectId} detail={data} />
      <div className="task-detail-body">
        <ErrorText message={error} />
        <CancelReason projectId={nav.projectId} task={task} />
        <TaskNotices projectId={nav.projectId} task={task} />
        <TaskCleanupNotice projectId={nav.projectId} detail={data} />
        <TaskReviewFile nav={nav} task={task} />
        <TaskProposals detail={data} />
        <TaskFiles nav={nav} task={task} />
        <TaskGitHubLinks nav={nav} detail={data} />
        <TaskRefs nav={nav} detail={data} />
        <TaskChats nav={nav} detail={data} />
        <TaskSteps projectId={nav.projectId} detail={data} stepDrafts={stepDrafts} />
        <TaskReviews nav={nav} detail={data} />
        <TaskHistory events={data.events} />
      </div>
    </div>
  );
}
