// タスクの作業の進み具合のうち、チャットに添えるタスク（ChatTask）で運ぶ形と、チャットの一覧で塗るのに要る関数。パソコンとスマホで同じ割合・同じ文を出す。
// チャットの取り決めはタスクの取り決めを読めないので、塗るのに要る分だけをここに置く（どの状態で何を数えるかは @shared/tasks/steps）

/** チャットに添える進み（進みの割合を出す状態で、数えるものがあり、作業を頼まれたチャットかその先祖のときだけ） */
export interface ChatTaskProgress {
  checked: number;
  total: number;
  /** 数えているものの名前（「実装 1 のステップ」。コアが作って送るので、スマホは数えるものの種類を知らなくてよい） */
  name: string;
  /** 作業を頼まれたチャット */
  worker_chat_id: number;
  /** 作業を頼まれたチャットまでの深さ（0 = そのチャット自身・1 = その親・2 = 親の親） */
  depth: number;
}

/** 進んだ割合（0〜1。数えるものがなければ null） */
export const ratioOf = (checked: number, total: number): number | null => (total > 0 ? Math.min(1, Math.max(0, checked / total)) : null);

/** 数えているものと数（「実装 1 のステップ 6/9」） */
export const progressCountText = ({ name, checked, total }: Pick<ChatTaskProgress, "name" | "checked" | "total">): string => `${name} ${checked}/${total}`;

/** 進みの文（乗せた説明と読み上げ。先祖の行に出すときは、自分の作業と取り違えないよう「子チャットの作業: 」を付ける） */
export const progressText = (progress: ChatTaskProgress): string => `${progress.depth > 0 ? "子チャットの作業: " : ""}${progressCountText(progress)}`;

/** 進みを持つチャット（progress は、進みを知らない本体からは届かない） */
interface ProgressChat {
  id: number;
  task: { progress?: ChatTaskProgress | null } | null;
}

/** そのチャットに添えた進み（なければ null） */
export const progressOf = (chat: Pick<ProgressChat, "task">): ChatTaskProgress | null => chat.task?.progress ?? null;

/** 作業を頼まれたチャットごとの、並んでいるチャットのうちいちばん近いものの深さ（別のタスクの作業とは混ぜない） */
export function nearestDepths(chats: Iterable<Pick<ProgressChat, "task">>): Map<number, number> {
  const depths = new Map<number, number>();
  for (const chat of chats) {
    const p = progressOf(chat);
    if (p) depths.set(p.worker_chat_id, Math.min(p.depth, depths.get(p.worker_chat_id) ?? Infinity));
  }
  return depths;
}

/**
 * 1 つの一覧で進みを出すチャット（チャットの ID → 進み）。作業を頼まれたチャットが並んでいればそのチャット、並んでいなければ、並んでいるいちばん近い先祖だけ
 * （親と子の両方に出すと、2 つの作業が進んでいるように見えるため）
 */
export function nearestProgress(chats: readonly ProgressChat[]): Map<number, ChatTaskProgress> {
  const depths = nearestDepths(chats);
  const out = new Map<number, ChatTaskProgress>();
  for (const chat of chats) {
    const p = progressOf(chat);
    if (p && p.depth === depths.get(p.worker_chat_id)) out.set(chat.id, p);
  }
  return out;
}
