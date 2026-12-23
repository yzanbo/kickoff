import { createElement, useState, type ReactNode } from "react";
import type { ChatGroup } from "@shared/groups/types";
import { NewChatItem } from "@/features/chat/ui";
import { deleteGroup, renameGroup, useGroupMenu, type RunGroupAction } from "@/features/groups/ui";

/**
 * 自分で作ったグループの見出しの操作（サイドバーのプロジェクトごと・ボードのグループの列で共通）: 「…」・右クリックのメニュー（新しいチャット・名前を変更・削除）と、
 * 名前を変えているグループ。プロジェクトはグループの project_id から分かるので受けない。
 * run は失敗の出し方（省けばお知らせのダイアログ）、extra はメニューの下に足す項目
 */
export function useGroupActions({ run, extra }: { run?: RunGroupAction; extra?: ReactNode } = {}) {
  const [renaming, setRenaming] = useState<number>();
  const menu = useGroupMenu({
    // チャットの右クリックと同じく、どこで始めるか（グループのバッジと作業場所のバッジ「本体」）を項目の右に添える
    lead: (g) => createElement(NewChatItem, { place: { projectId: g.project_id, group: g.id }, sameAs: "" }),
    onRename: (g) => setRenaming(g.id),
    onDelete: (g) => void deleteGroup(g, run),
    extra,
  });
  return {
    /** 「…」のボタン button・開いているメニュー menu・右クリックで開く openFor */
    menu,
    isRenaming: (group: ChatGroup) => renaming === group.id,
    startRename: (group: ChatGroup) => setRenaming(group.id),
    endRename: () => setRenaming(undefined),
    /** 入力欄を閉じてから、変えた名前を保存する */
    rename: (group: ChatGroup, name: string) => {
      setRenaming(undefined);
      renameGroup(group, name, run);
    },
  };
}
