import "./KanbanBody.css";
import type { ReactElement } from "react";
import { useBoard } from "./BoardContext";
import { BoardLanes } from "./BoardLanes";
import { FlatTasks } from "./FlatTasks";
import { LaneGroupCreate } from "./GroupCreateForm";
import { ProjectGroupColumns } from "./ProjectGroupColumns";
import { ListSections, StateColumns } from "./StateColumn";
import { useGroupLaneDrop } from "./useGroupLaneDrop";
import { linkBeforeGroupMove, useTaskLaneDrop } from "./useTaskLaneDrop";
import type { useBoardCards } from "./useBoardCards";
import type { BoardPart, KanbanModel } from "./boardModel";
import { taskDropTargetOf, type ChatBucket } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { ProjectDrag } from "@/features/projects/ui";

interface Props {
  /** 描き分けのモデル（boardModel.ts。プロジェクトのグループ → レーン → 中身 → 列 → カード） */
  model: KanbanModel<PlacedDraft>;
  /** 作業場所のレーンにプロジェクト名を添える（いくつかのプロジェクトが並ぶ全プロジェクトのボード） */
  showLaneProject: boolean;
  foldPlace: string;
  cards: ReturnType<typeof useBoardCards>;
  /** プロジェクトのレーンのドラッグ（全プロジェクトのボードだけ） */
  laneDrag: ProjectDrag | null;
}

/**
 * カンバン（プロジェクト・全プロジェクトで共通）の中身。描き分けはモデルが決め（レーンに分けるか・中身はグループの列 / 分けない並び / 状態の列 / リスト）、
 * ここはその木を描くだけ。表示（ボード / リスト）は中の部品が受ける
 */
export function KanbanBody({ model, showLaneProject, foldPlace, cards, laneDrag }: Props) {
  const { kind, projectId, layout } = useBoard();
  // レーンを落とし先にする（プロジェクトのボードのグループのレーン・タスクのレーン）。ボードの受け手（BoardShell）の中で作り、印を読む
  const groupLaneDrop = useGroupLaneDrop(projectId, layout.groupLanes);
  // タスクのレーン: カードをタスクのレーンへ落とすとつなぎ、「タスクなし」へ落とすと外す
  const taskLaneDrop = useTaskLaneDrop(projectId, layout.taskLanes);
  const laneDrop = groupLaneDrop.laneProps ?? taskLaneDrop.laneProps;
  const allProjects = kind === "all";
  const { list } = model;
  const render = list ? cards.row : cards.card;

  /**
   * 1 つのまとまり（レーンの中か、レーンに分けない全体）の中身。lane はそのレーン（タスクのレーンの中のグループの列は、レーンのタスクにつないでから移す）。
   * 戻り値の型は、種類（BoardPart の kind）を足して case を書き忘れると型の検査で落ちるように書く（ReactNode は undefined を含むので気づけない）
   */
  const part = (p: BoardPart<PlacedDraft> | null, lane?: ChatBucket<PlacedDraft>): ReactElement | null => {
    if (!p) return null;
    switch (p.kind) {
      case "groups": {
        // グループの列: グループを列にして並べ、カードのドラッグでグループを移す
        const taskTarget = layout.taskLanes && lane ? taskDropTargetOf(lane) : undefined;
        return <ProjectGroupColumns part={p} list={list} foldPlace={foldPlace} render={render} beforeMove={taskTarget && ((moved) => linkBeforeGroupMove(moved, taskTarget))} />;
      }
      // 状態で分けない: 下書き → チャット（並び順）を 1 つの並びに（ボードはカードを幅に合わせて折り返し、リストは 1 列）
      case "flat":
        return <FlatTasks part={p} list={list} showDraftProject={allProjects} foldPlace={foldPlace} render={render} />;
      // リスト: 下書き → 状態のまとまり → アーカイブ済み を縦に
      case "list":
        return <ListSections part={p} showDraftProject={allProjects} foldPlace={foldPlace} render={cards.row} />;
      case "columns":
        return <StateColumns part={p} showDraftProject={allProjects} foldPlace={foldPlace} render={cards.card} />;
    }
  };

  if (model.sections) {
    return (
      <BoardLanes
        sections={model.sections}
        list={list}
        foldPlace={foldPlace}
        showProject={showLaneProject}
        drag={laneDrag}
        {...(laneDrop ? { laneProps: laneDrop } : {})}
        // 「チャットのグループを作成」はレーンの見出しのプロジェクト名の右に置く（全プロジェクトのボードのグループの列）
        actions={layout.byGroup && allProjects ? (lane) => lane.projectId !== undefined && <LaneGroupCreate projectId={lane.projectId} /> : undefined}
      >
        {(lane) => part(lane.part, lane.bucket)}
      </BoardLanes>
    );
  }
  return <div className={list ? "board-list" : model.whole?.kind === "flat" ? "board-flat" : "board-columns"}>{part(model.whole)}</div>;
}
