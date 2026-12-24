import type { ToolViewOpenRequest } from "./toolViewRequest";

/** 頼みの作業場所へ切り替えた様子（arrived = 覚えた作業場所が、一度は頼みの作業場所になった） */
export interface FollowedRequest {
  request: ToolViewOpenRequest;
  arrived: boolean;
}

/**
 * 作業場所に付く画面への頼みについて、次にすること（純粋）。following = ツールパネルが覚えている作業場所（書きかけを聞いている間は、見せているものより先に替わる）。
 * switch = 頼みの作業場所へ切り替える / stay = もう頼みの作業場所にいるので、そこに留める（あとからチャットの一覧が届いても、そのチャットの作業場所へ替わらないように） / drop = 頼みを捨てる / none = 渡せるのを待つ。
 * 一度頼みの作業場所になったあとで違う作業場所に替わったら、利用者がやめたか、別の場所を開いたので捨てる（残すと、あとで勝手に切り替わる）。
 * 覚えた作業場所が替わったのを見るまでは arrived にしない（StrictMode の effect の流し直しでは、まだ替わる前の値が来る）
 */
export function followRequestStep(request: ToolViewOpenRequest | undefined, following: string | undefined, before: FollowedRequest | null): { act: "none" | "switch" | "stay" | "drop"; followed: FollowedRequest | null } {
  if (!request) return { act: "none", followed: null };
  if ((request.worktree ?? null) === (following ?? null)) return { act: before?.request === request ? "none" : "stay", followed: { request, arrived: true } };
  if (before?.request === request && before.arrived) return { act: "drop", followed: null };
  return { act: "switch", followed: { request, arrived: false } };
}
