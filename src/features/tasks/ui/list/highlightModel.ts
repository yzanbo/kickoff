// タスクの一覧で灰色の地を付ける行の計算。いま見えているチャット（サイドバーで灰色になる行と同じ: URL の中央のチャット＋右の欄で見えている子チャット）の、
// 一覧のプロジェクトのタスクを目立たせる
import type { Chat } from "@shared/chat/types";

/** いま見えているチャットの ID（中央のチャットを先に、右の欄の子チャットを ID の順に。同じ ID は 1 つ。並びが同じなら同じ文字になるよう並べる） */
export function visibleChatIds(centerId: number | null, children: ReadonlySet<number>): number[] {
  const rest = [...children].filter((id) => id !== centerId).sort((a, b) => a - b);
  return centerId === null ? rest : [centerId, ...rest];
}

/**
 * 目立たせるタスクの番号（チャットがつながる番号付きのタスク。直につないだ・親から引き継いだ・フォルダの中のノートのチャットのどれも）。
 * ほかのプロジェクトのチャットは、番号が同じでも目立たせない（画面だけの別ウィンドウは、メインのウィンドウと別のプロジェクトの一覧を出せる）。
 * 並びは chats の順（見えているチャットの並びで渡せば、中央のチャットのタスクが先。スクロールの行き先の順）
 */
export function highlightedTaskNumbers(chats: readonly Pick<Chat, "project_id" | "task">[], projectId: number): ReadonlySet<number> {
  const numbers = new Set<number>();
  for (const chat of chats) if (chat.project_id === projectId && chat.task) numbers.add(chat.task.number);
  return numbers;
}

/** 最後に選び直したチャットの、この一覧のタスクの番号（見えているチャットの中で引く。見えていない・ほかのプロジェクト・タスクのないチャットは null） */
export function selectedTaskOf(chatId: number, chats: readonly Pick<Chat, "id" | "project_id" | "task">[], projectId: number): number | null {
  const chat = chats.find((c) => c.id === chatId);
  return chat && chat.project_id === projectId && chat.task ? chat.task.number : null;
}
