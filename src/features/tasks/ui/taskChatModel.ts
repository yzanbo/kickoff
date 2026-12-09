// タスクとチャットのつながりの画面の計算: 1 件の画面の「チャット」の欄の分け方・チャットの知らせの当て方・「＋」と右クリックで選ぶもの
import { chatName, type Chat } from "@shared/chat/types";
import { compareTasks, isClosedState } from "@shared/tasks/flow";
import { matchesWords, queryWords, taskNumberTexts } from "@shared/tasks/search";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";

/** そのチャットがいまこのタスクにつながっているか（チャットに添えたタスクで見る。コアが添えるのは同じプロジェクトのタスクだけ） */
export const chatInTask = (chat: Chat, projectId: number, number: number): boolean => chat.project_id === projectId && chat.task?.number === number;

/**
 * チャットの知らせを 1 件に当てる（並んでいて、まだこのタスクにつながっているチャットだけ置き換える）。
 * 入った・出たはここでは変えない（並びに要るほかのチャットも変わりうるので、chatMembershipChanged で読み直す）
 */
export function withChatUpdate(detail: TaskDetail, chat: Chat, projectId: number): TaskDetail {
  const at = detail.chats.findIndex((c) => c.id === chat.id);
  if (at < 0 || !chatInTask(chat, projectId, detail.task.number)) return detail;
  return { ...detail, chats: detail.chats.map((c, i) => (i === at ? chat : c)) };
}

/** 消したチャットを外す（なければ同じ値） */
export function withoutChat(detail: TaskDetail, chatId: number): TaskDetail {
  return detail.chats.some((c) => c.id === chatId) ? { ...detail, chats: detail.chats.filter((c) => c.id !== chatId) } : detail;
}

/** チャットがこのタスクに入った・出たか（並んでいるかと、いまつながっているかが違う。まだ届いていない 1 件は読み直さない） */
export function chatMembershipChanged(detail: TaskDetail | undefined, chat: Chat, projectId: number): boolean {
  return detail !== undefined && detail.chats.some((c) => c.id === chat.id) !== chatInTask(chat, projectId, detail.task.number);
}

/** 上に並ぶチャット（直につないだ・ファイルのチャット）と、その下に畳む子チャット（親から引き継いだもの） */
export interface ChatTop {
  chat: Chat;
  children: Chat[];
}

export interface TaskChatSections {
  /** 直につないだチャット（上に並ぶ先祖が見えない子チャットも、ここに並べる） */
  direct: ChatTop[];
  /** タスクのフォルダの中のファイルのチャット（外せない） */
  files: ChatTop[];
  /** アーカイブしたチャット（つながり方によらず、まとめて畳む） */
  archived: Chat[];
  /** アーカイブしていないチャットの数（欄の見出しの数） */
  count: number;
}

/** 最後に動いた順（同じなら新しく作った順。チャットの一覧と同じ並び。頼むボタンの頼む先も） */
export const byActive = (a: Chat, b: Chat) => b.active_at.localeCompare(a.active_at) || b.id - a.id;

const isTop = (chat: Chat) => chat.task?.link !== "inherited";

/**
 * 「チャット」の欄の分け方: 直につないだチャットの下に、そこから引き継いだ子チャット（孫も）を畳み、その下にファイルのチャット、
 * いちばん下にアーカイブしたチャット。子チャットは、親をたどっていちばん近い上に並ぶチャットの下に置く（どれも最後に動いた順）
 */
export function taskChatSections(chats: readonly Chat[]): TaskChatSections {
  const sorted = [...chats].sort(byActive);
  const live = sorted.filter((c) => !c.archived_at);
  const byId = new Map(live.map((c) => [c.id, c]));
  const parentOf = (c: Chat) => (c.parent_chat_id === null ? undefined : byId.get(c.parent_chat_id));
  const topOf = (chat: Chat): Chat | null => {
    // 輪になっていても止まる
    const seen = new Set<number>([chat.id]);
    for (let p = parentOf(chat); p && !seen.has(p.id); p = parentOf(p)) {
      if (isTop(p)) return p;
      seen.add(p.id);
    }
    return null;
  };
  const children = new Map<number, Chat[]>();
  const tops: Chat[] = [];
  for (const chat of live) {
    const top = isTop(chat) ? null : topOf(chat);
    if (top) children.set(top.id, [...(children.get(top.id) ?? []), chat]);
    else tops.push(chat);
  }
  const entry = (chat: Chat): ChatTop => ({ chat, children: children.get(chat.id) ?? [] });
  return {
    direct: tops.filter((c) => c.task?.link !== "file").map(entry),
    files: tops.filter((c) => c.task?.link === "file").map(entry),
    archived: sorted.filter((c) => c.archived_at),
    count: live.length,
  };
}

/** 外せるか（ファイルのチャットは、ファイルをフォルダの外へ動かすまで外せない） */
export const canUnlink = (chat: Chat): boolean => chat.task !== null && chat.task.link !== "file";

/** ファイルのチャットを外せない理由（押せない「タスクから外す」に添える） */
export const FILE_CHAT_NOTE = "タスクのフォルダの中のファイルのチャットは外せません（ファイルをフォルダの外へ動かすと外れます）";

/**
 * 「＋」で選べるチャット（このタスクにまだつながっていない、アーカイブしていないもの。chats は同じプロジェクトの最後に動いた順）。
 * 名前と、つながっているタスクの番号で探す。多ければ limit 件まで出し、残りの数を返す
 */
export function chatsToPick(chats: readonly Chat[], number: number, query: string, limit: number): { shown: Chat[]; more: number } {
  const words = queryWords(query);
  const all = chats.filter((c) => !c.archived_at && c.task?.number !== number && matchesWords(words, [chatName(c, "ui"), ...(c.task ? taskNumberTexts(c.task.number) : [])]));
  return { shown: all.slice(0, limit), more: Math.max(0, all.length - limit) };
}

/**
 * チャットの右クリックで選べるタスク（一覧と同じ並び）。探していなければ済・取消は出さず、その数を返す
 * （たまっていく済・取消で、いま進めているタスクが埋もれないように）。番号（「0063」「63」）と名前で探す
 */
export function tasksToPick(tasks: readonly TaskSummary[], query: string): { shown: TaskSummary[]; closedHidden: number } {
  const words = queryWords(query);
  const sorted = [...tasks].sort(compareTasks);
  if (words.length > 0) return { shown: sorted.filter((t) => matchesWords(words, [...taskNumberTexts(t.number), t.name])), closedHidden: 0 };
  const open = sorted.filter((t) => !isClosedState(t.state));
  return { shown: open, closedHidden: sorted.length - open.length };
}
