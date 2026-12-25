// 移す前に見せるもの: 元の作業場所で動いている内蔵ターミナル（terminal が登録する関数）と、移す先で作業中のほかのチャット
import type { RunningTerminal } from "@shared/workplaceMove/types";
import type { ChatRunPort, ChatStoreDeps } from "@/features/chat/core/index";

export type { RunningTerminal };

/**
 * 作業場所で動いている内蔵ターミナルを聞く関数（terminal が createTerminal の中で workplaceMove.api.provideRunningTerminals で登録する。
 * ワークツリーを消すときの API WorktreeTerminalsPort はこれに止める関数を足したもので、terminal は同じものを両方に渡す）
 */
export interface RunningTerminalsPort {
  /** dir（とその中）で動いているターミナル。projectId を渡せばそのプロジェクトか、プロジェクトのないものだけ（null ならどのプロジェクトのものも） */
  in(dir: string, projectId: number | null): RunningTerminal[];
}

/** 子チャットだけをほかのプロジェクトへ移そうとしたときの断り（画面のルートと AI の move_workplace で同じ文。親を置いたまま移らないように） */
export const CHILD_PROJECT_MOVE_REFUSAL = "子チャットはほかのプロジェクトへ移せません（いちばん上の親チャットを移すと、子チャットも一緒に移ります）";

/** 区切りと AI への文に書くターミナルの呼び名（「名前（コマンド）」） */
export const terminalLabel = (t: RunningTerminal): string => (t.command ? `${t.title}（${t.command}）` : t.title);

/** 移す先（いまあるワークツリーか本体。target が undefined = 新しいワークツリー）で作業中の、ほかのチャットの数。初めの作業場所を用意している新しいチャットは、本体を指しているだけなので数えない */
export function busyChatsIn(store: Pick<ChatStoreDeps, "chats">, runner: Pick<ChatRunPort, "isBusy" | "isUnplaced">, projectId: number, selfId: number, target: string | null | undefined): number {
  if (target === undefined) return 0;
  return store.chats.list({ projectId }).filter((c) => c.id !== selfId && c.worktree_path === target && runner.isBusy(c.id) && !runner.isUnplaced(c.id)).length;
}
