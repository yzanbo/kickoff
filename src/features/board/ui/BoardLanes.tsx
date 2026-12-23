import type { CSSProperties, MouseEvent } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { useFolds } from "@/foundation/ui/hooks/useFold";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { useRowBudgets } from "@/foundation/ui/hooks/useProgressiveRows";
import { projectHue, projectTone, useProjectGroupMenu, useProjects } from "@/features/projects/ui";
import { bucketMembers, newChatPlaceOf, type ChatBucket, type DraftTarget, type ChatGrouping, useBucketHueOf } from "@/features/chatList/ui";
import type { Chat } from "@shared/chat/types";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { BoardLane, type LaneOptions } from "./BoardLane";
import type { LaneSection } from "./boardModel";
import { LaneMenu, type LaneTask } from "./LaneHead";
import { ProjectGroupLanes } from "./ProjectGroupLanes";

/** レーンのまとめ方（色を決めるため。グループ・グループなしのレーンがあればグループ別、作業場所のレーンがあれば作業場所別、プロジェクトのレーンだけなら色はプロジェクトから） */
function laneGrouping(lanes: readonly ChatBucket<PlacedDraft>[]): ChatGrouping {
  if (lanes.some((l) => l.kind === "group" || l.kind === "ungrouped")) return "group";
  return lanes.some((l) => l.place) ? "worktree" : "none";
}

/**
 * レーンの見出しの地の色（サイドバーのプロジェクトのカードと同じく、薄い色の地を横幅いっぱいに敷く）。プロジェクトのレーンはプロジェクトの色（--hue。
 * 地は ProjectMark.css のチップと共通）、グループ・作業場所のレーンはサイドバー・タブの列のまとまりと同じ色（--hue。bucketHues.ts）。色のないレーンは灰色の地
 */
function useLaneTint(lanes: readonly ChatBucket<PlacedDraft>[]): (lane: ChatBucket<PlacedDraft>) => { className: string; style?: CSSProperties } {
  const projectIds = [...new Set(lanes.flatMap((l) => (l.projectId === undefined ? [] : [l.projectId])))];
  const hueOf = useBucketHueOf(laneGrouping(lanes), projectIds, true);
  // プロジェクトの色（色を変えたら描き直す）
  const { projectsById } = useProjects();
  return (lane) => {
    if (lane.kind === "project" && lane.projectId !== undefined) {
      const project = projectsById.get(lane.projectId);
      // 共通のレーンは灰色の地（どのプロジェクトの色でもない）。一覧にまだなければ色は ID から仮に決める
      const tone = projectTone(project ?? { kind: null, hue: projectHue(lane.projectId) });
      return { className: cx("lane-project", tone.className), style: tone.style };
    }
    const hue = hueOf(lane);
    return hue === null ? { className: "lane-plain" } : { className: "lane-hued", style: { "--hue": hue } as CSSProperties };
  };
}

/** レーンが縦に取る行の数（リストはレーンのすべて、ボードの状態の列は横に並ぶのでいちばん長い列） */
function laneRows(lane: ChatBucket<PlacedDraft>, list: boolean): number {
  if (list || !lane.children?.length) return lane.chats.length;
  return Math.max(...lane.children.map((c) => c.chats.length));
}

/**
 * ボードをレーンに分けて出す。レーンはモデルのレーン（boardModel.ts。まとまりはグループ・作業場所・プロジェクト・タスク）で、
 * レーンの中身（children: 下書きと状態の列・リストのまとまり）は呼ぶ側が描く。全プロジェクトのボードのプロジェクトのレーンは、プロジェクトのグループの見出しで区切る。
 * レーンとグループの見出しの開閉は、ボード（foldPlace）とモデルの開閉の決まりで覚える（完了・取消のタスクのレーンは初めは閉じる）。
 * レーンの見出しの右クリックは、そのレーンで始める「新しいチャット」（どこで始めるかのバッジを添える。チャットの右クリックと同じ NewChatItem。
 * プロジェクトのレーン・フォルダのない作業場所のレーンでは出さない）と、レーンに並ぶチャット（子・孫も）をまとめて既読にする「◯ 件を既読にする」
 */
export function BoardLanes({
  sections,
  foldPlace,
  ...options
}: LaneOptions & {
  sections: readonly LaneSection<PlacedDraft>[];
  /** レーンの開閉を覚える場所（ボードごと） */
  foldPlace: string;
}) {
  const lanes = sections.flatMap((s) => s.lanes);
  const tint = useLaneTint(lanes.map((l) => l.bucket));
  // レーンの見出しの右クリックのメニュー（そのレーンで始める新しいチャット・まとめて既読にする）
  const laneMenu = useContextMenu<{ place: DraftTarget | null; branch: string | null; task: LaneTask | null; chats: readonly Chat[] }>();
  const groupMenu = useProjectGroupMenu();
  const folds = useFolds(foldPlace, [...sections.flatMap((s) => (s.head ? [s.head.open.key] : [])), ...lanes.map((l) => l.open.key)]);
  const isShown = (section: LaneSection<PlacedDraft>) => section.head === null || folds.openOf(section.head.open);
  // 最初に描く行の上限（hooks/useProgressiveRows.ts）を、上のレーンから順に配る。レーンの中で列が横に並ぶボードは、いちばん長い列の分だけ縦に場所を取る
  const rows = sections.flatMap((s) => s.lanes.map((l) => (isShown(s) && folds.openOf(l.open) ? laneRows(l.bucket, options.list) : 0)));
  const budgets = useRowBudgets(rows);
  const openLaneMenu = (e: MouseEvent, lane: ChatBucket<PlacedDraft>) => {
    const task = lane.task && lane.projectId !== undefined ? { projectId: lane.projectId, number: lane.task.number } : null;
    laneMenu.open(e, { place: newChatPlaceOf(lane), branch: lane.place?.name ?? null, task, chats: bucketMembers(lane) });
  };
  const drawLanes = (section: LaneSection<PlacedDraft>) =>
    section.lanes.map((model) => {
      const open = folds.openOf(model.open);
      return (
        <BoardLane
          key={model.bucket.key}
          {...options}
          model={model}
          open={open}
          onToggle={() => folds.set(model.open.key, !open)}
          tint={tint(model.bucket)}
          budget={budgets[lanes.indexOf(model)]}
          onMenu={openLaneMenu}
        />
      );
    });
  return (
    <div className="board-lanes">
      {lanes.length === 0 && <p className="empty-note column-empty">チャットはありません</p>}
      {sections.map((section) => {
        const { head } = section;
        if (!head) return drawLanes(section);
        const open = isShown(section);
        return (
          <ProjectGroupLanes
            key={head.open.key}
            slot={head.slot}
            count={section.lanes.length}
            open={open}
            onToggle={() => folds.set(head.open.key, !open)}
            drag={options.drag}
            onMenu={groupMenu.open}
          >
            {drawLanes(section)}
          </ProjectGroupLanes>
        );
      })}
      {laneMenu.menu && <LaneMenu at={laneMenu.menu.at} {...laneMenu.menu.value} onClose={laneMenu.close} />}
      {groupMenu.element}
    </div>
  );
}
