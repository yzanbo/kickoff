import type { DragEvent } from "react";
import type { Chat } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import { useOverMarkWriter } from "@/foundation/ui/kit/drag/overMarks";
import { showDropHint } from "@/foundation/ui/kit/DropHint";
import { alert } from "@/foundation/ui/kit/ask";
import { childRowsDrop } from "./childRowDrop";
import { chatDropLookup, draggedChats, draggingChats, topmostChats, useChatOrder, useManualChatReorder, useChatLayout } from "@/features/chatList/ui";
import { detachChild, raiseChildren } from "@/features/childChats/ui";
import { knownChat } from "@/features/chat/ui";
import type { RowDropKind, RowKey } from "./rowKeyModel";

type Side = "before" | "after" | "into";

/** 行（ChatRow）に付ける、手動の並べ替えの落とし先 */
export interface RowReorderProps {
  /**
   * 入る位置の線（data-drop="before" / "after"）・子にする行の枠（"into"）を引く所（useOverMarkAt(owner, key) の印の中身が Side。
   * 行が自分の分だけを読むので、線が替わっても一覧を描き直さない）
   */
  mark: { owner: string; key: string };
  handlers: { onDragOver: (e: DragEvent) => void; onDragLeave: (e: DragEvent) => void; onDrop: (e: DragEvent) => void };
}

/** 外すのに失敗したとき（作業中になった・消えたなど） */
const reportDetach = (e: unknown) => void alert("親から外せませんでした", errorMessage(e));

/** いま運んでいるチャット（選んでいた複数も。読み込んだ一覧で分かるもの） */
const dragged = (): Chat[] => draggedChats(draggingChats() ?? []);

/**
 * サイドバーのチャットの行をドラッグで並べ替える（同じまとまり（グループ・作業場所・固定・アーカイブ済み）の中だけ）。
 * どの行が並べ替えの落とし先か（受けない・子の行だけ・並べ替えと子の行）は行の表が決め（scope は表に渡す並べ替えの範囲）、propsFor は決めた行に付ける受け方を返す。
 * 行に重ねると、カーソルが行の上半分なら前・下半分なら後ろに線を出し、落とすとそこへ動かして手動の並びを保存する（useManualChatReorder。
 * 最近順・状態順なら手動に切り替わる）。選んでいた複数を運んだら、元の並びのまま続けてそこへ並べる（先祖と一緒に選んだ子は先祖についていく）。
 * ほかのまとまり・ほかのプロジェクトのチャット・子チャットが混ざっていたら受けず（線を出さない）、外側の落とし先（グループへ移す・プロジェクトへ移す・アーカイブ）に任せる。
 * 子チャットの行のドラッグは、親から外す落とし先にする（childRowsDrop。確かめてから detachChild）: 自分の先祖の行（いまの親より上）に
 * 重ねると枠を出してその子に上げ（選んでいた複数は全部がその行の子孫ならまとめて。確かめは 1 回）、まとめないときの一覧の行の間では親のないチャットにして
 * その位置へ置く。同じ家系のほかの行には落とせない
 */
export function useChatRowReorder(projectId: number, chats: readonly Chat[], enabled: boolean) {
  const order = useChatOrder(chats, projectId, enabled);
  const { canMove, changes, move, insert } = useManualChatReorder(order);
  const { grouping } = useChatLayout();
  // 線・枠を出す行（key は行のキー。同じチャットがほかの置き場・ほかの親の下にも出るので、重ねた行にだけ出す。detail は入る位置）。
  // 行が受けたら外へ渡さないので、受けたときは印がなくても receive する（外側のグループの前の印を消す）
  const { owner, put, receive, clear } = useOverMarkWriter<RowKey, Side>();

  const sideOf = (e: DragEvent): "before" | "after" => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientY < r.top + r.height / 2 ? "before" : "after";
  };
  /** 運んでいるものを、この行に重ねたときの親から外す扱い（子チャットのドラッグでなければ null） */
  const childDrop = (chat: Chat) => {
    const list = dragged();
    return list.length === 0 ? null : childRowsDrop(list, chat, knownChat, grouping === "none", chatDropLookup.detachReason);
  };
  /** 並べ替えで動かすもの（先祖と一緒に選んだ子は先祖についていくので除く） */
  const movedIds = () => topmostChats(dragged(), chatDropLookup.parentOf).map((c) => c.id);

  /** 子チャットのドラッグ（親から外す）の落とし先（row はこの行のキー） */
  const childHandlers = (chat: Chat, row: RowKey): RowReorderProps["handlers"] => ({
    onDragOver: (e) => {
      const drop = childDrop(chat);
      if (!drop) return;
      // 子チャットの行は親の行の中にあるので、外側の行・グループの落とし先へ渡さない
      e.stopPropagation();
      if (drop.kind === "block") {
        receive(e);
        if (drop.reason) showDropHint(drop.reason, e.clientX, e.clientY);
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      put(e, row, drop.kind === "into" ? "into" : sideOf(e));
      if (drop.note) showDropHint(drop.note, e.clientX, e.clientY, "note");
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) clear(row);
    },
    onDrop: (e) => {
      const drop = childDrop(chat);
      if (!drop) return;
      e.stopPropagation();
      e.preventDefault();
      clear();
      if (drop.kind === "block") return;
      const [one] = drop.chats;
      if (drop.kind === "into") {
        if (drop.chats.length > 1) return void raiseChildren(drop.chats, chat.id, drop.note).catch(reportDetach);
        return void detachChild(one, { parentId: chat.id }).catch(reportDetach);
      }
      const side = sideOf(e);
      void detachChild(one, { parentId: null, groupId: null })
        .then((detached) => detached && insert(projectId, detached.id, chat.id, side))
        .catch(reportDetach);
    },
  });

  /** 行の表の 1 行に付ける落とし先（row は行のキー。drop が child なら子の行の落とし先だけ） */
  const propsFor = (chat: Chat, row: RowKey, drop: RowDropKind): RowReorderProps => {
    const id = chat.id;
    const child = childHandlers(chat, row);
    const mark = { owner, key: row };
    if (drop === "child") return { mark, handlers: child };
    return {
      mark,
      handlers: {
        onDragOver: (e) => {
          if (childDrop(chat)) return child.onDragOver(e);
          const moved = movedIds();
          if (!canMove(moved, id)) return;
          // 同じまとまりの中の並べ替えは、外側の落とし先（グループ・プロジェクト）に渡さない
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "move";
          const side = sideOf(e);
          // 落としても並びが変わらない所（選んだものの間・すぐ前後）には線を出さない
          if (!changes(moved, id, side)) return receive(e);
          put(e, row, side);
        },
        onDragLeave: child.onDragLeave,
        onDrop: (e) => {
          if (childDrop(chat)) return child.onDrop(e);
          const moved = movedIds();
          if (!canMove(moved, id)) return;
          e.preventDefault();
          e.stopPropagation();
          clear();
          move(projectId, moved, id, sideOf(e));
        },
      },
    };
  };
  return { propsFor, scope: order.scope };
}
