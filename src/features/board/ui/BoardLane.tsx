import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { FoldHead, type FoldLook } from "@/foundation/ui/kit/FoldHead";
import { RowBudgetScope } from "@/foundation/ui/hooks/useProgressiveRows";
import type { ProjectDrag } from "@/features/projects/ui";
import type { ChatBucket } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { LaneModel } from "./boardModel";
import { LaneTitle } from "./LaneHead";

/** レーンの見出しの見た目（FoldHead の look。件数は名前のボタンの中） */
const FOLD_LANE: FoldLook = { wrap: "board-lane", head: "board-lane-head", name: "board-lane-name", count: "board-lane-count", countInName: true };

/** どのレーンにも同じに渡すもの（ボードごとに決まる） */
export interface LaneOptions {
  /** レーンの中をリストで並べる（リスト表示。レーンの中の状態のまとまりを縦に並べる） */
  list: boolean;
  /** 作業場所のレーンに、どのプロジェクトのものかを添える（いくつかのプロジェクトが並ぶボード） */
  showProject: boolean;
  /** プロジェクトのレーンのドラッグ（並べ替えとグループの移動。つかむのは見出し。プロジェクトのボードでは null） */
  drag: ProjectDrag | null;
  /** レーンの要素に付けるもの（カードのドロップ先にするなど） */
  laneProps?: (lane: ChatBucket<PlacedDraft>) => { className?: string } & Record<string, unknown>;
  /** レーンの見出しの名前の右に置く操作（全プロジェクトのボードの「チャットのグループを作成」） */
  actions?: (lane: ChatBucket<PlacedDraft>) => ReactNode;
  /** レーンの中身 */
  children: (lane: LaneModel<PlacedDraft>) => ReactNode;
}

/** レーン 1 本。見出しで開閉する（名前だけでなく、見出しの空いているところを押しても） */
export function BoardLane({
  model,
  open,
  onToggle,
  tint,
  budget,
  onMenu,
  list,
  showProject,
  drag,
  laneProps,
  actions,
  children,
}: LaneOptions & {
  model: LaneModel<PlacedDraft>;
  open: boolean;
  onToggle: () => void;
  /** 見出しの地の色 */
  tint: { className: string; style?: CSSProperties };
  /** このレーンで最初に描く行の上限 */
  budget: number;
  onMenu: (e: MouseEvent, lane: ChatBucket<PlacedDraft>) => void;
}) {
  const lane = model.bucket;
  const extra = laneProps?.(lane) ?? {};
  const projectId = drag && lane.kind === "project" ? lane.projectId : undefined;
  // つかめないレーン（共通）は undefined
  const handle = projectId === undefined ? undefined : drag?.handle(projectId);
  return (
    <section {...extra} {...(projectId === undefined ? {} : drag?.projectProps(projectId, "y"))} className={cx("board-lane", extra.className)}>
      <FoldHead
        {...(handle && { draggable: true, title: "ドラッグでプロジェクトを並べ替える（サイドバーの並びとグループも変わる）", ...handle })}
        data-drop-row
        look={FOLD_LANE}
        open={open}
        onToggle={onToggle}
        onClick={(e) => {
          // 見出しの空いているところ（名前の右・「チャットのグループを作成」の右など）を押しても開閉する。中のボタン・入力欄（作成の欄）はそちらの動き
          if (!(e.target as HTMLElement).closest("button, a, input, select, textarea, .lane-group-create")) onToggle();
        }}
        label={<LaneTitle lane={lane} showProject={showProject} />}
        // 送る前の新しいチャット（下書き。New Chat）も 1 つと数える（サイドバーのグループの見出しと同じ）
        count={lane.chats.length + lane.drafts.length}
        actions={actions?.(lane)}
        className={cx(tint.className, actions && "board-lane-head-actions")}
        style={tint.style}
        onContextMenu={(e) => {
          e.stopPropagation();
          onMenu(e, lane);
        }}
      />
      {open && (
        <div className={list ? "lane-list" : "board-columns lane-columns"}>
          <RowBudgetScope value={budget}>{children(model)}</RowBudgetScope>
        </div>
      )}
    </section>
  );
}
