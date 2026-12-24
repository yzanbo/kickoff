import { createElement, useState, type ReactNode } from "react";
import type { ChatGroup } from "@shared/groups/types";
import { NewChatItem, type NewChatPlace } from "@/features/chat/ui";
import { deleteGroup, renameGroup, useGroupMenu } from "@/features/groups/ui";

/**
 * 自分で作ったグループの見出しの操作（サイドバーのプロジェクトごと・ボードのグループの列で共通）: 「…」・右クリックのメニュー（新しいチャット・名前を変更・削除）と、
 * 名前を変えているグループ。プロジェクトはグループの project_id から分かるので受けない。extra はメニューの下に足す項目。
 * newChat は「新しいチャット」を始める所（ボードのレーンの中の列はそのレーンの作業場所・タスク。グループは足す）で、省けばプロジェクトの本体、null なら項目を出さない
 */
export function useGroupActions({ extra, newChat }: { extra?: ReactNode; newChat?: NewChatPlace | null } = {}) {
  const [renaming, setRenaming] = useState<number>();
  const menu = useGroupMenu({
    // チャットの右クリックと同じく、どこで始めるか（グループのバッジと作業場所のバッジ「本体」「WT」）を項目の右に添える
    lead: (g) => (newChat === null ? null : createElement(NewChatItem, { place: { projectId: g.project_id, ...newChat, group: g.id }, sameAs: "" })),
    onRename: (g) => setRenaming(g.id),
    onDelete: (g) => void deleteGroup(g),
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
      renameGroup(group, name);
    },
  };
}
