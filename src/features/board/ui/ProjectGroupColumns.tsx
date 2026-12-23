import type { ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { open } from "@/foundation/ui/navigation/open";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { GroupSections } from "./GroupSections";
import { useGroupBoard } from "./useGroupBoard";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { BeforeChange } from "@/features/chat/ui";
import { useGroups } from "@/features/groups/ui";
import type { BoardPart } from "./boardModel";

/**
 * グループの列（全プロジェクトのボードはプロジェクトのレーンの中、プロジェクトのボードはレーンごとか全体）: モデルのそのプロジェクトのグループの列
 * （自分で作ったグループと No Chat Group。チャットのないグループも出す）。部品は GroupSections、状態と操作は useGroupBoard で、
 * カードを列へドラッグするとそのグループへ移し、ほかのプロジェクトのチャットを落とすと確かめてからこのプロジェクトへ移してそのグループに入れる
 * （作業中なら落とせない）。「チャットのグループを作成」はレーンの見出しのプロジェクト名の右にある（KanbanBody が置く LaneGroupCreate。ボード・リストとも）。列の見出しのドラッグで並べ替え、名前のダブルクリックで名前を変え、「…」で削除。
 * 中のチャット・下書きはボードで絞り込んだ（名前の検索・アーカイブ・作業場所）このプロジェクトの分。
 * 列の＋は、そのプロジェクトのボードへ移って、そのグループで新しいチャットを始める（全プロジェクトの画面ではチャットを開かない）
 */
export function ProjectGroupColumns({
  part,
  list,
  foldPlace,
  render,
  beforeMove,
}: {
  part: Extract<BoardPart<PlacedDraft>, { kind: "groups" }>;
  list: boolean;
  /** アーカイブ済みのまとまりの開閉を覚える場所（ボード。グループはまとまりのキーで分ける） */
  foldPlace: string;
  /** カード（ボード）・行（リスト）の描き方 */
  render: (chat: Chat) => ReactNode;
  /** 運んだチャットから、グループを移す前に呼ぶものを作る（プロジェクトのボードのタスクのレーンの中: レーンのタスクにつなぐ。useGroupTargets の before） */
  beforeMove?: (chats: readonly Chat[]) => BeforeChange | null;
}) {
  const groups = useGroups(part.projectId);
  // グループの名前の変更・削除・並べ替え・ドロップの状態と操作（No Chat Group の位置はモデルのもの）
  const board = useGroupBoard({ projectId: part.projectId, groups, ungroupedAt: part.ungroupedAt, beforeMove });
  return (
    <>
      <GroupSections
        part={part}
        board={board}
        onNewChat={(target) => open({ kind: "newChat", projectId: target.projectId, groupId: target.group })}
        render={render}
        foldPlace={foldPlace}
        list={list}
      />
      {/* 操作の失敗とグループの「…」メニュー */}
      <ErrorText message={board.error} />
      {board.actions.menu.menu}
    </>
  );
}
