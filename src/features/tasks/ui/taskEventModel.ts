// 1 件の画面の「記録」の 1 行の文（誰が・いつは部品が添える。時刻の書き方は画面の土台の time に任せる）
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import { inboxItemName } from "@shared/tasks/names";
import { PROPOSAL_KIND_LABELS, type TaskEventDetail } from "@shared/tasks/types";
import { firstLine } from "./taskStateModel";

/** 理由・メモは 1 行目だけを括弧に入れる（全文は取消の理由の欄にある） */
const reasonPart = (reason: string | null): string => {
  const line = firstLine(reason);
  return line ? `（理由: ${line}）` : "";
};

/** 何が変わったか */
export function eventText(detail: TaskEventDetail): string {
  switch (detail.kind) {
    case "created":
      return detail.from_inbox ? `受け箱の「${inboxItemName(detail.from_inbox)}」からタスクにした` : "タスクを作った";
    case "imported":
      return detail.from_backup ? "控えから取り込んだ" : "フォルダを取り込んだ";
    case "state":
      return `状態を「${TASK_STATE_LABELS[detail.from]}」から「${TASK_STATE_LABELS[detail.to]}」にした${reasonPart(detail.reason)}`;
    case "renamed":
      return `名前を「${detail.from}」から「${detail.to}」に変えた`;
    case "cancel_reason":
      return `取消の理由を直した${reasonPart(detail.reason)}`;
    case "chat_linked":
      return `チャット「${detail.title}」をつないだ`;
    case "chat_unlinked":
      if (detail.left_project) return `チャット「${detail.title}」をほかのプロジェクトへ移したので外れた`;
      return detail.moved ? `チャット「${detail.title}」をほかのタスクへつなぎ替えた` : `チャット「${detail.title}」を外した`;
    case "proposal":
      return `確かめ「${PROPOSAL_KIND_LABELS[detail.proposal]}」を${detail.result === "accepted" ? "押した" : "しないにした"}`;
  }
}
