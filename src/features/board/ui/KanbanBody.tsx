import "./KanbanBody.css";
import { useBoard } from "./BoardContext";
import { BoardLanes } from "./BoardLanes";
import { FlatTasks } from "./FlatTasks";
import { LaneGroupCreate } from "./GroupCreateForm";
import { ProjectGroupColumns } from "./ProjectGroupColumns";
import { ListSections, StateColumns } from "./StateColumn";
import { useGroupLaneDrop } from "./useGroupLaneDrop";
import { linkBeforeGroupMove, useTaskLaneDrop } from "./useTaskLaneDrop";
import type { useBoardCards } from "./useBoardCards";
import type { useProjectLaneReorder } from "./useProjectLaneReorder";
import { taskDropTargetOf, type ChatBucket } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";

interface Props {
  buckets: ChatBucket<PlacedDraft>[];
  drafts: readonly PlacedDraft[];
  /** 作業場所のレーンにプロジェクト名を添える（いくつかのプロジェクトが並ぶ全プロジェクトのボード） */
  showLaneProject: boolean;
  foldPlace: string;
  cards: ReturnType<typeof useBoardCards>;
  laneReorder: ReturnType<typeof useProjectLaneReorder>;
}

/** 1 つのまとまり（レーンの中か、レーンに分けない全体）の中身 */
interface Part {
  chats: ChatBucket<PlacedDraft>["chats"];
  /** 状態の列（レーンの中ならレーンの子） */
  columns: ChatBucket<PlacedDraft>[];
  drafts: readonly PlacedDraft[];
  archivedKey: string;
  /** グループの列のプロジェクト（全プロジェクトのボードではレーンのプロジェクト） */
  projectId: number | undefined;
  /** 中を描くレーン（レーンに分けるときだけ） */
  lane?: ChatBucket<PlacedDraft>;
}

/**
 * カンバン（プロジェクト・全プロジェクトで共通）の中身。外はレーンに分けるか、中は列の分け方（グループの列 / 分けない / 状態の列）で描き分ける。
 * 表示（ボード / リスト）は中の部品が受ける。分け方は BoardContext の layout（layout.ts の boardLayout）
 */
export function KanbanBody({ buckets, drafts, showLaneProject, foldPlace, cards, laneReorder }: Props) {
  const { kind, projectId, layout } = useBoard();
  // レーンを落とし先にする（プロジェクトのボードのグループのレーン・タスクのレーン）。ボードの受け手（BoardShell）の中で作り、印を読む
  const groupLaneDrop = useGroupLaneDrop(projectId, layout.groupLanes);
  // タスクのレーン: カードをタスクのレーンへ落とすとつなぎ、「タスクなし」へ落とすと外す
  const taskLaneDrop = useTaskLaneDrop(projectId, layout.taskLanes);
  const laneDrop = groupLaneDrop.laneProps ?? taskLaneDrop.laneProps;
  const allProjects = kind === "all";
  const list = layout.view === "list";
  const render = list ? cards.row : cards.card;

  const part = ({ chats, columns, drafts: partDrafts, archivedKey, projectId: groupProject, lane }: Part) => {
    // グループの列: グループを列にして並べ、カードのドラッグでグループを移す。タスクのレーンの中では、レーンのタスクにつないでから移す
    if (layout.byGroup) {
      if (groupProject === undefined) return null;
      const taskTarget = layout.taskLanes && lane ? taskDropTargetOf(lane) : undefined;
      return (
        <ProjectGroupColumns
          projectId={groupProject}
          chats={chats}
          drafts={partDrafts}
          list={list}
          foldPlace={foldPlace}
          render={render}
          beforeMove={taskTarget && ((moved) => linkBeforeGroupMove(moved, taskTarget))}
        />
      );
    }
    // 状態で分けない: 下書き → チャット（並び順）を 1 つの並びに（ボードはカードを幅に合わせて折り返し、リストは 1 列）
    if (layout.flat)
      return <FlatTasks chats={chats} drafts={partDrafts} list={list} showDraftProject={allProjects} foldPlace={foldPlace} archivedKey={archivedKey} render={render} />;
    // 状態の列（リストなら 下書き → 状態のまとまり → アーカイブ済み を縦に）
    return list ? (
      <ListSections columns={columns} drafts={partDrafts} showDraftProject={allProjects} foldPlace={foldPlace} archivedKey={archivedKey} render={cards.row} />
    ) : (
      <StateColumns columns={columns} drafts={partDrafts} showDraftProject={allProjects} foldPlace={foldPlace} render={cards.card} />
    );
  };

  // レーンに分ける（全プロジェクトのボードのグループの列は、いつもプロジェクトのレーンの中で、そのプロジェクトのグループに分ける）
  if (layout.laneSplit || (layout.byGroup && allProjects)) {
    return (
      <BoardLanes
        lanes={buckets}
        list={list}
        foldPlace={foldPlace}
        showProject={showLaneProject}
        {...laneReorder}
        {...(laneDrop ? { laneProps: laneDrop } : {})}
        // 「グループを作成」はレーンの見出しのプロジェクト名の右に置く（全プロジェクトのボードのグループの列）
        actions={layout.byGroup && allProjects ? (lane) => lane.projectId !== undefined && <LaneGroupCreate projectId={lane.projectId} /> : undefined}
      >
        {(lane) =>
          part({ chats: lane.chats, columns: lane.children ?? [], drafts: lane.drafts, archivedKey: `${lane.key}/archived`, projectId: allProjects ? lane.projectId : projectId, lane })
        }
      </BoardLanes>
    );
  }
  return (
    <div className={list ? "board-list" : layout.flat ? "board-flat" : "board-columns"}>
      {part({ chats: buckets[0]?.chats ?? [], columns: buckets, drafts, archivedKey: layout.flat ? "flat/archived" : "archived", projectId })}
    </div>
  );
}
