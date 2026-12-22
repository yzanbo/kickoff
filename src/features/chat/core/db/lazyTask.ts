// チャットに添えるタスク（Chat の task）を、読まれたときに決める。chats の表の店（chats.ts）の中で使う
import type { Chat } from "@shared/chat/types";
import type { ChatTaskOf } from "@/features/chat/core/ports";

/**
 * 行から読んだチャットに task を足す（読まれたときに決めて値に置き換える。書けば、その値にする）。
 * 決めるには上の機能の表と、決まるまで親を読むので、task の重さへの手当てはここに置く: 読まないチャット（実行の中で記録を足すたびに引くもの・
 * メニューバーで数えないものなど）は払わず、つながりを決めたばかりの呼び手は書いて済ませる（読む側で場合分けしない）。
 * 知らせ・応答は JSON にするときに読むので、変えたあと引き直したチャットなら変えたあとのつながりになる。
 * onFail: 決められなかったとき（null にするのはここだけ。「タスクがない」と見分ける所は chat.api.requireTaskOf で読む）
 */
export function withLazyTask(row: Omit<Chat, "task">, taskOf: () => ChatTaskOf | null, onFail: (err: unknown) => void): Chat {
  const chat = row as Chat;
  const settle = (task: Chat["task"]) => Object.defineProperty(chat, "task", { value: task, enumerable: true, writable: true, configurable: true });
  Object.defineProperty(chat, "task", {
    enumerable: true,
    configurable: true,
    get: () => {
      let task: Chat["task"] = null;
      // 決められなくても、チャットの知らせ・応答は止めない（JSON にする途中で投げると、知らせた操作まで失敗するため）
      try {
        task = taskOf()?.(chat) ?? null;
      } catch (err) {
        onFail(err);
      }
      settle(task);
      return task;
    },
    set: (task: Chat["task"]) => void settle(task),
  });
  return chat;
}
