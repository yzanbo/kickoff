import type { ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { open } from "@/foundation/ui/navigation/open";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { GroupSections } from "./GroupSections";
import { useGroupBoard } from "./useGroupBoard";
import { useChatSort } from "./useChatSort";
import { useBoard } from "./BoardContext";
import { useChatBuckets } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { useGroups } from "@/features/groups/ui";

/**
 * 全プロジェクトのボードの「列: グループ」の、1 つのプロジェクトのレーンの中身: そのプロジェクトのグループの列（自分で作ったグループ → No Group。
 * チャットのないグループも出す）。部品は GroupSections、状態と操作は useGroupBoard で、
 * カードを列へドラッグするとそのグループへ移し、ほかのプロジェクトのチャットを落とすと確かめてからこのプロジェクトへ移してそのグループに入れる
 * （作業中なら落とせない）。「グループを作成」はレーンの見出しのプロジェクト名の右にある（KanbanView の LaneGroupCreate。ボード・リストとも）。列の見出しのドラッグで並べ替え、名前のダブルクリックで名前を変え、「…」で削除。
 * chats・drafts は全プロジェクトのボードで絞り込んだ（名前の検索・アーカイブ・作業場所）このプロジェクトの分。
 * 列の＋は、そのプロジェクトのボードへ移って、そのグループで新しいチャットを始める（全プロジェクトの画面ではチャットを開かない）
 */
export function ProjectGroupColumns({
  projectId,
  chats,
  drafts,
  list,
  foldPlace,
  render,
  beforeMove,
}: {
  projectId: number;
  chats: readonly Chat[];
  drafts: readonly PlacedDraft[];
  list: boolean;
  /** アーカイブ済みのまとまりの開閉を覚える場所（ボード。グループはまとまりのキーで分ける） */
  foldPlace: string;
  /** カード（ボード）・行（リスト）の描き方 */
  render: (chat: Chat) => ReactNode;
  /** グループを移す前に流すもの（プロジェクトのボードのタスクのレーンの中: レーンのタスクにつなぐ。false ならグループも移さない） */
  beforeMove?: (chats: Chat[]) => Promise<boolean>;
}) {
  const groups = useGroups(projectId);
  // グループの名前の変更・削除・並べ替え・ドロップの状態と操作（絞り込みは全プロジェクトのボードのものを使う）
  const board = useGroupBoard({ projectId, groups, beforeMove });
  // 列の中は、ボードの並び順で
  const { compare } = useChatSort([projectId]);
  // 列の分け方の「グループ×状態」なら、グループの中を状態でも分けて小見出しで区切る
  const { byState } = useBoard().layout;
  const buckets = useChatBuckets(chats, { by: byState ? ["group", "status"] : "group", project: projectId, drafts, keepEmpty: true, sort: compare });
  return (
    <>
      <GroupSections
        projectId={projectId}
        buckets={buckets}
        board={board}
        onNewChat={(target) => open({ kind: "newChat", projectId: target.projectId, groupId: target.group })}
        render={render}
        foldPlace={foldPlace}
        list={list}
        byState={byState}
      />
      {/* 操作の失敗とグループの「…」メニュー */}
      <ErrorText message={board.error} />
      {board.groupMenu.menu}
    </>
  );
}
