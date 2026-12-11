// タスク候補の行に乗せたときの説明（候補の記録の行と取消の理由）。時刻の書き方は呼ぶ側が渡す（1 件の画面の「記録」と同じ画面の土台の time）
import { ACTOR_LABELS, type Actor, type CandidateEvent, type CandidateItem } from "@shared/tasks/types";
import { candidateMoveText } from "@/features/tasks/ui/taskEventModel";

/** 「人が」「AI が」（英字で終わる呼び名だけ「が」の前を空ける） */
const doneBy = (actor: Actor): string => {
  const label = ACTOR_LABELS[actor];
  return /[A-Za-z0-9]$/.test(label) ? `${label} が` : `${label}が`;
};

/** 記録の 1 行（「AI が 今日 16:43 に入れた」「人が 昨日 21:25 に名前を「a」から「b」に変えた」） */
export function candidateEventLine(event: CandidateEvent, formatTime: (iso: string) => string): string {
  const what = event.detail.kind === "added" ? "入れた" : candidateMoveText(event.detail.from, event.detail.to);
  return `${doneBy(event.actor)} ${formatTime(event.created_at)} に${what}`;
}

/** 行に乗せたときの説明（記録を古い順に 1 行ずつ。取消なら最後に理由。どちらもなければ undefined = 説明を出さない） */
export function candidateRowTip(item: Pick<CandidateItem, "events" | "state" | "cancel_reason">, formatTime: (iso: string) => string): string | undefined {
  const lines = item.events.map((e) => candidateEventLine(e, formatTime));
  if (item.state === "cancelled" && item.cancel_reason) lines.push(`取消の理由: ${item.cancel_reason}`);
  return lines.length > 0 ? lines.join("\n") : undefined;
}
