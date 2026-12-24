// タスクとチャットのつながりの画面の計算: 1 件の画面の「チャット」の欄の分け方・チャットの知らせの当て方・🔗 と右クリックで選ぶもの・外すの出し方
import { compareTasks, isClosedState } from "@shared/chat/chatTask";
import { COUNTED_COLUMNS, type CountedColumn } from "@shared/chat/stateCounts";
import { STATE_LOOKS, summarizeStates } from "@shared/chat/stateLooks";
import { chatName, type AgentState, type Chat } from "@shared/chat/types";
import { matchesWords, queryWords, taskNumberTexts } from "@shared/tasks/search";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";
import { splitArchived } from "@/foundation/ui/lib/splitArchived";
import { ancestorsOf, byActive } from "@/features/chat/ui";

/** そのチャットがいまこのタスクにつながっているか（チャットに添えたタスクで見る。コアが添えるのは同じプロジェクトのタスクだけ） */
export const chatInTask = (chat: Chat, projectId: number, number: number): boolean => chat.project_id === projectId && chat.task?.number === number;

/**
 * タスクと一緒に開くチャット: 作業を頼まれたチャット（worker_chat_id。子チャットのこともある）、なければ最後に動いた親のないチャット、なければ null。
 * chats は画面が知っているプロジェクトのチャット。どちらの決め方でも、いまこのタスクにつながる、アーカイブしていない、ノートのものでないチャットだけ
 */
export function taskChatToOpen(task: Pick<TaskSummary, "number" | "worker_chat_id">, projectId: number, chats: readonly Chat[]): Chat | null {
  const linked = chats.filter((c) => !c.archived_at && c.note_path === null && chatInTask(c, projectId, task.number));
  return linked.find((c) => c.id === task.worker_chat_id) ?? linked.filter((c) => c.parent_chat_id === null).sort(byActive)[0] ?? null;
}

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

const isTop = (chat: Chat) => chat.task?.link !== "inherited";

/**
 * 「チャット」の欄の分け方: 直につないだチャットの下に、そこから引き継いだ子チャット（孫も）を畳み、その下にファイルのチャット、
 * いちばん下にアーカイブしたチャット。子チャットは、親をたどっていちばん近い上に並ぶチャットの下に置く（どれも最後に動いた順）
 */
export function taskChatSections(chats: readonly Chat[]): TaskChatSections {
  const [live, archived] = splitArchived([...chats].sort(byActive));
  const byId = new Map(live.map((c) => [c.id, c]));
  // 祖先は根 → 親の順なので、いちばん近い上に並ぶチャットは後ろから探す（並んでいない親・輪の所で止まる）
  const topOf = (chat: Chat): Chat | null => ancestorsOf(chat, (id) => byId.get(id)).findLast(isTop) ?? null;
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
    archived,
    count: live.length,
  };
}

/** まとまりの中のチャット全部（上に並ぶチャットと、その下の子チャット） */
export const chatsOfTops = (tops: readonly ChatTop[]): Chat[] => tops.flatMap((top) => [top.chat, ...top.children]);

/** 畳んだ「チャット」の欄の見出しに出す中の様子: 状態ごとの印と文（marks）か、薄い文字の 1 文（text） */
export type ChatsHeadNote = { marks: { state: CountedColumn; text: string }[] } | { text: string };

/**
 * 畳んだ見出しの様子（states = アーカイブしていないチャットの状態）。「作業中 2・回答待ち 1」のように数え、1 件だけなら数を付けない。
 * 急ぐものがなければ「すべて既読」（1 件なら「既読」）、アーカイブしていないチャットがなければ「アーカイブ済みのみ」か「まだありません」
 */
export function chatsHeadNoteOf(states: readonly AgentState[], archived: number): ChatsHeadNote {
  if (states.length === 0) return { text: archived > 0 ? "アーカイブ済みのみ" : "まだありません" };
  const { counts } = summarizeStates(states);
  const marks = COUNTED_COLUMNS.filter((state) => counts[state] > 0).map((state) => ({
    state,
    text: states.length === 1 ? STATE_LOOKS[state].label : `${STATE_LOOKS[state].label} ${counts[state]}`,
  }));
  if (marks.length > 0) return { marks };
  return { text: states.length === 1 ? STATE_LOOKS.read.label : "すべて既読" };
}

/**
 * 「タスクから外す」（1 件の画面の行の × と右クリック・チャットの右クリック）の出し方: 押せる（true）・ファイルのチャットなので押せない
 * （false。ファイルをフォルダの外へ動かすまで外せない）・出さない（null。つながっていない・子チャット（親と同じタスクなので、外すなら親から外す））
 */
export const unlinkOf = (chat: Pick<Chat, "parent_chat_id" | "task">): boolean | null => (chat.parent_chat_id !== null || chat.task === null ? null : chat.task.link !== "file");

/** チャットの右クリックの「タスクにつなぐ…」（link）・「ほかのタスクにつなぎ替える…」（relink）。アーカイブしたチャットと子チャットには出さない（null） */
export const linkItemOf = (chat: Pick<Chat, "parent_chat_id" | "archived_at" | "task">): "link" | "relink" | null =>
  chat.parent_chat_id !== null || chat.archived_at ? null : chat.task ? "relink" : "link";

/**
 * 🔗 で選べるチャット（このタスクにまだつながっていない、アーカイブしていない親のないもの。子チャットは親と同じタスクになるので出さない。
 * chats は同じプロジェクトの最後に動いた順）。名前と、つながっているタスクの番号で探す。多ければ limit 件まで出し、残りの数を返す
 */
export function chatsToPick(chats: readonly Chat[], number: number, query: string, limit: number): { shown: Chat[]; more: number } {
  const words = queryWords(query);
  const all = chats.filter(
    (c) => c.parent_chat_id === null && !c.archived_at && c.task?.number !== number && matchesWords(words, [chatName(c, "ui"), ...(c.task ? taskNumberTexts(c.task.number) : [])]),
  );
  return { shown: all.slice(0, limit), more: Math.max(0, all.length - limit) };
}

/**
 * チャットの右クリックで選べるタスク（一覧と同じ並び）。探していなければ完了・取消は出さず、その数を返す
 * （たまっていく完了・取消で、いま進めているタスクが埋もれないように）。番号（「0063」「63」）と名前で探す
 */
export function tasksToPick(tasks: readonly TaskSummary[], query: string): { shown: TaskSummary[]; closedHidden: number } {
  const words = queryWords(query);
  const sorted = [...tasks].sort(compareTasks);
  if (words.length > 0) return { shown: sorted.filter((t) => matchesWords(words, [...taskNumberTexts(t.number), t.name])), closedHidden: 0 };
  const open = sorted.filter((t) => !isClosedState(t.state));
  return { shown: open, closedHidden: sorted.length - open.length };
}
