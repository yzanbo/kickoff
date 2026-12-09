// タスクのまとまりへ落としたチャットをつなぐ・外すときの、画面の計算（確かめの文・親と一緒に済んだ子チャットを飛ばすか）
import { formatTaskNumber } from "@shared/chat/chatTask";
import type { TaskDetail } from "@shared/tasks/types";

/**
 * 2 件以上をまとめてつなぐときの確かめ（ほかのタスクにつながっているもの relink が 1 件以上のときだけ出す。1 件ならいつものつなぎ替えの確かめ）。
 * 全部がつなぎ替えなら「つなぎ替えますか」、混ざっていれば「つなぎますか」と、そのうちの数
 */
export function relinkConfirm(count: number, relink: number, task: { number: number; name: string }) {
  const all = relink === count;
  const target = `${formatTaskNumber(task.number)} ${task.name}`;
  return {
    title: `${count} 件を ${target} に${all ? "つなぎ替えますか" : "つなぎますか"}？`,
    message: `${all ? "どれも" : `うち ${relink} 件は`}ほかのタスクにつながっています。つなぎ替えると、元のタスクから外れます（どちらのタスクの記録にも残ります）。`,
    confirmLabel: all ? "つなぎ替える" : "つなぐ",
  };
}

/**
 * 前の応答（latest。そのタスクのいまのチャット）から見て、もう済んでいるか: つなぐなら、先につないだ親から引き継いでもう入っている。
 * 外すなら、先に外した親と一緒にもう出ている（応答がまだなければ済んでいない）
 */
export function alreadyDone(latest: TaskDetail | undefined, chatId: number, action: "link" | "unlink"): boolean {
  if (!latest) return false;
  const inside = latest.chats.some((c) => c.id === chatId);
  return action === "link" ? inside : !inside;
}
