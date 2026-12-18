// タスクのまとまりへ落としたチャットをつなぐ・外すときの、画面の計算（確かめの文）
import { taskTitle } from "@shared/chat/chatTask";

/**
 * 2 件以上をまとめてつなぐときの確かめ（ほかのタスクにつながっているもの relink が 1 件以上のときだけ出す。1 件ならいつものつなぎ替えの確かめ）。
 * 全部がつなぎ替えなら「つなぎ替えますか」、混ざっていれば「つなぎますか」と、そのうちの数
 */
export function relinkConfirm(count: number, relink: number, task: { number: number; name: string }) {
  const all = relink === count;
  const target = taskTitle(task);
  return {
    title: `${count} 件を ${target} に${all ? "つなぎ替えますか" : "つなぎますか"}？`,
    message: `${all ? "どれも" : `うち ${relink} 件は`}ほかのタスクにつながっています。つなぎ替えると、元のタスクから外れます（どちらのタスクの記録にも残ります）。`,
    confirmLabel: all ? "つなぎ替える" : "つなぐ",
  };
}
