// チャットの名前の見せ方: 保存する名前は変えず、タスクのチャットは表示するときに番号を前に付け、状態を添える（例: 「0063 ツールパネルでタスクを管理する ［検討中］」）。
// 名前が出る所（画面・通知・メニューバー・AI のツールの一覧・ウィンドウの題・スマホ）はここから作り、場所ごとに組み立てない
import { formatTaskNumber, TASK_STATE_LABELS, type ChatTask, type TaskState } from "./chatTask";
import { chatName } from "./types";

/** 名前を作るのに要るもの（メニューバーの材料のように、チャットの一部だけを持つ所からも渡せる。title が null はまだ名前がない） */
export interface ChatLabelSource {
  title: string | null;
  task: Pick<ChatTask, "number" | "state"> | null;
}

/** 画面で分けて描く部品（タスクのないチャットは number と state が null） */
export interface ChatLabelParts {
  /** タスクの番号（4 桁にそろえたもの） */
  number: string | null;
  /** 名前（空なら代わりの名前。chatName の決まり） */
  name: string;
  state: TaskState | null;
}

/** 名前を max 文字で切る（切ったら末尾を「…」に。サロゲートペアを割らないよう文字の単位で数える） */
function clipName(name: string, max: number): string {
  const chars = [...name];
  return chars.length <= max ? name : `${chars.slice(0, max - 1).join("")}…`;
}

/** 名前の部品（audience は空の名前の代わりの文の選び方。chatName と同じ） */
export function chatLabelParts(chat: ChatLabelSource, audience: "ai" | "ui"): ChatLabelParts {
  const name = chatName(chat.title ?? "", audience);
  return chat.task ? { number: formatTaskNumber(chat.task.number), name, state: chat.task.state } : { number: null, name, state: null };
}

/**
 * 文だけの所の名前（通知・メニューバー・AI のツールの一覧・ウィンドウの題など）。タスクのないチャットは chatName と同じ。
 * maxName を渡すと名前だけを切る（番号と状態は切らない。幅の決まったメニューの行）
 */
export function chatLabelText(chat: ChatLabelSource, audience: "ai" | "ui", maxName?: number): string {
  const parts = chatLabelParts(chat, audience);
  const name = maxName === undefined ? parts.name : clipName(parts.name, maxName);
  return parts.number === null || parts.state === null ? name : `${parts.number} ${name} ［${TASK_STATE_LABELS[parts.state]}］`;
}

/**
 * 名前で探すときの文（番号を前に付けた名前）。4 桁の番号の中に数の書き方も入るので「0063」でも「63」でも、「63 ツール」のように続けても当たる。
 * 状態の文は入れない（「中」で探すと、名前に関係のない検討中・実行中のチャットまで当たるため）
 */
export function chatSearchText(chat: ChatLabelSource): string {
  const name = chatName(chat.title ?? "", "ui");
  return chat.task ? `${formatTaskNumber(chat.task.number)} ${name}` : name;
}
