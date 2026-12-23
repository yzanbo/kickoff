import { useEffect, useSyncExternalStore } from "react";
import { useRoute } from "@/foundation/ui/navigation/router";
import { useKnownProjectChat } from "@/features/projects/ui/projectChats";

/** プロジェクトごとの、ツールパネルのコードの画面が見ている作業場所と、そのとき付いていったチャット（とその作業場所） */
export interface Followed {
  /** 付いていったチャットと作業場所（"<チャット>:<作業場所>"。同じなら付いていき直さない） */
  follow: string | null;
  /** 見ている作業場所（ワークツリーのフォルダ。undefined なら本体） */
  worktree: string | undefined;
}

// ツールパネルの中身を切り替えて描き直しても、見ている作業場所を残す（ウィンドウを閉じるまで）
const states = new Map<number, Followed>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const NOT_FOLLOWING: Followed = { follow: null, worktree: undefined };
const setState = (projectId: number, next: Followed) => {
  states.set(projectId, next);
  listeners.forEach((l) => l());
};

/** このウィンドウのツールパネルが、そのプロジェクトで見ている作業場所（本体・まだ見ていなければ undefined。ほかのウィンドウに聞かれて答える） */
export const toolPanelWorktreeOf = (projectId: number): string | undefined => states.get(projectId)?.worktree;

/**
 * ツールパネルのファイル・検索・変更・履歴・DB が見る作業場所。
 * 真ん中に開いているチャット（このプロジェクトのもの）に付いていく: そのチャットを開いた・チャットの作業場所が変わったら、その作業場所に切り替える。
 * チャット以外の画面では直前のまま。中の切り替えで選んだ作業場所は、次にチャット（か、その作業場所）が変わるまで保つ。
 * ツールパネルの別ウィンドウでも、メインのウィンドウの画面（RouteContext）で決める
 */
export function useToolPanelWorktree(projectId: number): [string | undefined, (worktree: string | undefined) => void] {
  const route = useRoute();
  const chat = useKnownProjectChat(route.name === "chat" ? route.chatId : 0);
  const stored = useSyncExternalStore(subscribe, () => states.get(projectId) ?? NOT_FOLLOWING);
  // 付いていく先が変わったら、描くときから切り替えた値を使い（effect を待たずに 1 回で描く）、覚えるのは描いたあと（知らせは要らない = この部品が読んだ値）
  const state = followWorktree(stored, chat, projectId);
  useEffect(() => {
    if (state !== stored) states.set(projectId, state);
  }, [state, stored, projectId]);
  // 開いたばかりのウィンドウでは、頼みで切り替えたあとにチャットの一覧が届く。届いたチャットに付いていくと、頼んだものが見えなくなる
  const follow = route.name === "chat" && !chat ? awaitedFollow(route.chatId) : state.follow;
  return [state.worktree, (worktree) => setState(projectId, { follow, worktree })];
}

/** 一覧がまだ届いていないチャットを開いている間に、作業場所を選んだ印 */
export const awaitedFollow = (chatId: number): string => `${chatId}:?`;

/**
 * 真ん中に開いているチャットに付いていった後の状態（変わらなければ同じ物を返す）。チャットがこのプロジェクトのものでなければ付いていかない。
 * 同じチャット・同じ作業場所なら、中で選び直した作業場所を残す。そのチャットの一覧が届く前に選んだもの（awaitedFollow）も残す
 */
export function followWorktree(state: Followed, chat: { id: number; project_id: number; worktree_path: string | null } | undefined, projectId: number): Followed {
  if (!chat || chat.project_id !== projectId) return state;
  const worktree = chat.worktree_path ?? undefined;
  const follow = `${chat.id}:${worktree ?? ""}`;
  if (state.follow === awaitedFollow(chat.id)) return { follow, worktree: state.worktree };
  return follow === state.follow ? state : { follow, worktree };
}
