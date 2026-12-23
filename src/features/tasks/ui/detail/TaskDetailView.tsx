import "./TaskDetail.css";
import "@/features/tasks/ui/parts/sectionNote.css";
import { ArrowLeft, SearchX } from "lucide-react";
import { formatTaskNumber } from "@shared/chat/chatTask";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { ClosingNotice } from "@/features/tasks/ui/closing/ClosingNotice";
import { reloadTaskDetail, useTaskDetail } from "@/features/tasks/ui/stores";
import type { TaskNav } from "@/features/tasks/ui/taskNav";
import { TaskOpenScope } from "@/features/tasks/ui/related/TaskOpenScope";
import { TaskChats } from "./TaskChats";
import { TaskDesignFiles } from "./TaskDesignFiles";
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
import { TaskSteps } from "./TaskSteps";

/**
 * 1 件の画面（一覧と同じ欄に出す）: 見出し（戻る・番号と名前・状態）・頼むボタン（状態ごと。startButtons.ts）・取消の理由・知らせ（片付けの知らせ・レビュー確認はレビューのファイル・設計確認は設計書と仕様書）・
 * AI の確かめ・ファイル・参考資料・チャット・ステップ・記録（ツールパネルと別ウィンドウで同じ並び）。
 * 中で押したノート・コード・PR・CI・URL はタスク関連ウィンドウで開き、この画面は残す（TaskOpenScope。チャットとほかのタスクは本体）。
 * 読めなければ（消したタスクなど）理由と一覧へ戻るボタン
 */
export function TaskDetailView({ nav, number }: { nav: TaskNav; number: number }) {
  const { data, error } = useTaskDetail(nav.projectId, number);
  if (!data) {
    const failure = data === null ? "タスクが見つかりません" : error;
    return (
      <div className="task-detail">
        <div className="task-detail-bar">
          <IconButton icon={ArrowLeft} label="一覧へ戻る" onClick={nav.back} />
          <span className="muted">{formatTaskNumber(number)}</span>
        </div>
        {failure && (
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
            {failure}
          </EmptyState>
        )}
      </div>
    );
  }
  const { task } = data;
  return (
    <TaskOpenScope projectId={nav.projectId} number={task.number} name={task.name}>
      <div className="task-detail">
        <TaskHeader nav={nav} task={task} />
        <TaskStartButtons projectId={nav.projectId} detail={data} />
        <div className="task-detail-body">
          <ErrorText message={error} />
          <CancelReason projectId={nav.projectId} task={task} />
          <TaskNotices projectId={nav.projectId} task={task} />
          <ClosingNotice projectId={nav.projectId} task={task} />
          <TaskReviewFile projectId={nav.projectId} task={task} />
          <TaskDesignFiles projectId={nav.projectId} task={task} />
          <TaskProposals detail={data} />
          <TaskFiles projectId={nav.projectId} task={task} />
          <TaskGitHubLinks nav={nav} detail={data} />
          <TaskRefs nav={nav} detail={data} />
          <TaskChats nav={nav} detail={data} />
          <TaskSteps projectId={nav.projectId} detail={data} />
          <TaskReviews projectId={nav.projectId} detail={data} />
          <TaskHistory events={data.events} />
        </div>
      </div>
    </TaskOpenScope>
  );
}
