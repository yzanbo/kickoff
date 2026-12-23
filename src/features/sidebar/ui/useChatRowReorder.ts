import type { RefCallback } from "react";
import type { Chat } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import { alert } from "@/foundation/ui/kit/ask";
import { useChatLayout, useChatOrder, useManualChatReorder, useTargetProps, type TargetRun } from "@/features/chatList/ui";
import { detachChild, raiseChildren } from "@/features/childChats/ui";
import type { RowDropKind, RowKey } from "./rowKeyModel";
import type { RowDropPlan } from "./rowDropModel";
import type { SidebarDropTypes } from "./sidebarDrops";

/** 行（ChatRow）の li に付ける、行の落とし先（受け手が道筋から見つける。印は行が useTargetMark(行のキー) で自分の分だけ読む） */
export interface RowReorderProps {
  ref: RefCallback<Element>;
}

/** 外すのに失敗したとき（作業中になった・消えたなど） */
const reportDetach = (e: unknown) => void alert("親から外せませんでした", errorMessage(e));

/**
 * サイドバーのチャットの行を、受け手の落とし先にする（判断は rowDropModel.ts の rowRule・childRowRule）。どの行が落とし先か（受けない・子の行だけ・
 * 並べ替えと子の行）は行の表が決め（scope は表に渡す並べ替えの範囲）、propsFor は決めた行の li に付けるものを返す。ID は行のキー（同じチャットが
 * ほかの置き場・ほかの親の下にも出るので、重ねた行にだけ線・枠を出す）。
 * 落とすと: 並べ替えは手動の並びを保存する（useManualChatReorder。最近順・状態順なら手動に切り替わる。選んでいた複数は元の並びのまま続けて置く）。
 * 子チャットは確かめてから親から外す（detachChild）: 先祖の行ならその子に上げ（選んでいた複数はまとめて。確かめは 1 回）、まとめないときの一覧の行の間なら
 * 親のないチャットにしてその位置へ置く（アーカイブ済みなら一緒に戻す）
 */
export function useChatRowReorder(projectId: number, chats: readonly Chat[], enabled: boolean) {
  const order = useChatOrder(chats, projectId, enabled);
  const { move, insert } = useManualChatReorder(order);
  const { grouping } = useChatLayout();
  const targets = useTargetProps<SidebarDropTypes>();

  /** 行 chat へ落としたときの動き */
  const run =
    (chat: Chat): TargetRun<RowDropPlan> =>
    (plan, note) => {
      if (plan.kind === "move") return move(projectId, plan.moved, chat.id, plan.side);
      if (plan.kind === "into") {
        if (plan.chats.length > 1) return void raiseChildren(plan.chats, chat.id, note).catch(reportDetach);
        return void detachChild(plan.chats[0], { parentId: chat.id }).catch(reportDetach);
      }
      void detachChild(plan.chat, { parentId: null, groupId: null, restore: true })
        .then((detached) => detached && insert(projectId, detached.id, chat.id, plan.side))
        .catch(reportDetach);
    };

  /** 行の表の 1 行に付ける落とし先（row は行のキー。drop が child なら子の行の落とし先だけ） */
  const propsFor = (chat: Chat, row: RowKey, drop: RowDropKind): RowReorderProps =>
    targets.propsFor(drop === "child" ? "childRow" : "row", row, { chat, order, flatList: grouping === "none" }, run(chat), row);
  return { propsFor, scope: order.scope };
}
