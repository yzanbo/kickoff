import { ClipboardList, Folder, FolderGit2, GitBranch, Square, type LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { useFolds } from "@/foundation/ui/hooks/useFold";
import type { BoardLane } from "./layout";
import { WORKPLACE_KIND_LABELS } from "@/foundation/ui/workplace/workplace";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import type { Placement } from "@/foundation/ui/lib/floating";
import { menuGroups } from "@/foundation/ui/kit/menuParts";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { FoldHead, type FoldLook } from "@/foundation/ui/kit/FoldHead";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { RowBudgetScope, useRowBudgets } from "@/foundation/ui/hooks/useProgressiveRows";
import { ProjectMark, ProjectMarkedName, projectHue, projectTone, useProjects } from "@/features/projects/ui";
import { bucketMembers, newChatPlaceOf, type ChatBucket, type DraftTarget, type ChatGrouping, useBucketHueOf } from "@/features/chatList/ui";
import { BulkSeenItem, NewChatItem, TaskStateBadge } from "@/features/chat/ui";
import type { Chat } from "@shared/chat/types";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { LaneModel } from "./boardModel";

const BOARD_LANE_LABELS: Record<BoardLane, string> = {
  group: "グループ",
  worktree: "作業場所（ブランチ）",
  project: "プロジェクト",
  task: "タスク",
};

/** ボタンに出す短い名前 */
const BOARD_LANE_SHORT_LABELS: Record<BoardLane, string> = {
  group: "グループ",
  worktree: "作業場所",
  project: "プロジェクト",
  task: "タスク",
};

/** レーンの分け方のボタンのアイコン（グループ = フォルダ・作業場所 = ブランチ・プロジェクト = プロジェクトの印・タスク = タスクの印。分けない = 1 つのまとまり） */
const LANE_ICONS: Record<BoardLane | "none", LucideIcon> = {
  none: Square,
  group: Folder,
  worktree: GitBranch,
  project: FolderGit2,
  task: ClipboardList,
};

/** レーンの見出しの見た目（FoldHead の look。件数は名前のボタンの中） */
const FOLD_LANE: FoldLook = { wrap: "board-lane", head: "board-lane-head", name: "board-lane-name", count: "board-lane-count", countInName: true };

/**
 * ボードの操作の行のレーンの分け方の切り替え（「分けない / グループ / 作業場所 / プロジェクト / タスク」のボタンの組。ボード・リストで共通）。
 * value はレーンに分けていなければ "none"。列の分け方と同じボタンの組
 */
export function LaneSelect({ value, options, onChange }: { value: BoardLane | "none"; options: readonly BoardLane[]; onChange: (value: BoardLane | "none") => void }) {
  return (
    <Segmented<BoardLane | "none">
      look="toggle"
      label="レーンの分け方"
      value={value}
      onChange={onChange}
      options={(["none", ...options] as const).map((l) => ({
        value: l,
        label: l === "none" ? "分けない" : BOARD_LANE_SHORT_LABELS[l],
        icon: LANE_ICONS[l],
        tip: l === "none" ? "レーンに分けない" : `${BOARD_LANE_LABELS[l]}ごとのレーンに分ける`,
      }))}
    />
  );
}

/**
 * レーンの見出しの印と名前（グループ・プロジェクト・作業場所・タスク。作業場所は見出しをサイドバーと同じ workplaceOf で出し、種類を添える。
 * タスクは番号と名前に状態のバッジを添える）
 */
function LaneTitle({ lane, showProject }: { lane: ChatBucket<PlacedDraft>; showProject: boolean }) {
  const { projectName } = useProjects();
  const { place, task } = lane;
  if (task || lane.kind === "untasked")
    return (
      <>
        <ClipboardList size={14} className="muted" />
        <span className="board-lane-label" title={lane.title}>
          {lane.label}
        </span>
        {task && <TaskStateBadge state={task.state} />}
      </>
    );
  if (place) {
    const kindLabel = WORKPLACE_KIND_LABELS[place.kind];
    // 複数のプロジェクトが並ぶボードでは、どのプロジェクトの作業場所かを添える
    const extra = showProject && lane.projectId !== undefined ? `${projectName(lane.projectId)} ・ ${kindLabel}` : kindLabel;
    return (
      <>
        <GitBranch size={14} className={cx(place.kind === "worktree" && "board-lane-worktree", place.kind === "missing" && "board-lane-gone")} />
        <span className="board-lane-label" title={lane.title}>
          {lane.label}
        </span>
        <span className="board-lane-extra">{extra}</span>
      </>
    );
  }
  if (lane.kind === "project" && lane.project) return <ProjectMarkedName project={lane.project} label={lane.label} nameClassName="board-lane-label" />;
  return (
    <>
      {lane.kind === "project" ? <ProjectMark /> : <Folder size={14} className="muted" />}
      <span className="board-lane-label">{lane.label}</span>
    </>
  );
}

/** タスクのレーンのタスク（右クリックの「タスクを開く」） */
type LaneTask = { projectId: number; number: number };

/**
 * レーンの見出しの右クリックのメニュー: そのレーンで始める「新しいチャット」（場所が決まるレーンだけ）か、タスクのレーンならツールパネルでそのタスクを開く「タスクを開く」・
 * レーンに並ぶチャットをまとめて既読にする
 */
function LaneMenu({ at, place, branch, task, chats, onClose }: { at: Placement; place: DraftTarget | null; branch: string | null; task: LaneTask | null; chats: readonly Chat[]; onClose: () => void }) {
  return (
    <PopupMenu at={at} label="レーンの操作" onClose={onClose}>
      {menuGroups([
        [
          task && (
            <MenuItem key="task" onSelect={() => openTarget({ kind: "task", projectId: task.projectId, number: task.number })}>
              <ClipboardList size={14} /> タスクを開く
            </MenuItem>
          ),
          place && (
            <NewChatItem
              key="new"
              place={place}
              branch={branch}
              sameAs=""
              onSelect={() => openTarget({ kind: "newChat", projectId: place.projectId, groupId: place.group, worktree: place.worktree })}
            />
          ),
        ],
        [<BulkSeenItem key="seen" chats={chats} />],
      ])}
    </PopupMenu>
  );
}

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
 * レーンの中身（children: 下書きと状態の列・リストのまとまり）は呼ぶ側が描く。
 * レーンは見出しで開閉でき（名前だけでなく、見出しの空いているところを押しても）、ボード（foldPlace）とモデルの開閉の決まりで覚える（完了・取消のタスクのレーンは初めは閉じる）。
 * レーンの見出しの右クリックは、そのレーンで始める「新しいチャット」（どこで始めるかのバッジを添える。チャットの右クリックと同じ NewChatItem。
 * プロジェクトのレーン・フォルダのない作業場所のレーンでは出さない）と、レーンに並ぶチャット（子・孫も）をまとめて既読にする「◯ 件を既読にする」
 */
export function BoardLanes({
  lanes,
  foldPlace,
  list = false,
  showProject = false,
  laneProps,
  headProps,
  actions,
  children,
}: {
  lanes: readonly LaneModel<PlacedDraft>[];
  /** レーンの開閉を覚える場所（ボードごと） */
  foldPlace: string;
  /** レーンの中をリストで並べる（リスト表示。レーンの中の状態のまとまりを縦に並べる） */
  list?: boolean;
  /** 作業場所のレーンに、どのプロジェクトのものかを添える（いくつかのプロジェクトが並ぶボード） */
  showProject?: boolean;
  /** レーンの要素に付けるもの（ドロップ先にするなど） */
  laneProps?: (lane: ChatBucket<PlacedDraft>) => { className?: string } & Record<string, unknown>;
  /** レーンの見出しに付けるもの（ドラッグでレーンを並べ替えるつかむところなど） */
  headProps?: (lane: ChatBucket<PlacedDraft>) => Record<string, unknown>;
  /** レーンの見出しの名前の右に置く操作（全プロジェクトのリストの「グループを作成」） */
  actions?: (lane: ChatBucket<PlacedDraft>) => ReactNode;
  /** レーンの中身 */
  children: (lane: LaneModel<PlacedDraft>) => ReactNode;
}) {
  const tint = useLaneTint(lanes.map((l) => l.bucket));
  // レーンの見出しの右クリックのメニュー（そのレーンで始める新しいチャット・まとめて既読にする）
  const laneMenu = useContextMenu<{ place: DraftTarget | null; branch: string | null; task: LaneTask | null; chats: readonly Chat[] }>();
  const folds = useFolds(
    foldPlace,
    lanes.map((l) => l.open.key),
  );
  // 最初に描く行の上限（hooks/useProgressiveRows.ts）を、上のレーンから順に配る。レーンの中で列が横に並ぶボードは、いちばん長い列の分だけ縦に場所を取る
  const budgets = useRowBudgets(lanes.map((l) => (folds.openOf(l.open) ? laneRows(l.bucket, list) : 0)));
  return (
    <div className="board-lanes">
      {lanes.length === 0 && <p className="empty-note column-empty">チャットはありません</p>}
      {lanes.map((model, i) => {
        const lane = model.bucket;
        const open = folds.openOf(model.open);
        const extra = laneProps?.(lane) ?? {};
        const head = tint(lane);
        const place = newChatPlaceOf(lane);
        return (
          <section key={lane.key} {...extra} className={cx("board-lane", extra.className)}>
            <FoldHead
              {...headProps?.(lane)}
              look={FOLD_LANE}
              open={open}
              onToggle={() => folds.set(model.open.key, !open)}
              onClick={(e) => {
                // 見出しの空いているところ（名前の右・「グループを作成」の右など）を押しても開閉する。中のボタン・入力欄（作成の欄）はそちらの動き
                if ((e.target as HTMLElement).closest("button, a, input, select, textarea, .lane-group-create")) return;
                folds.set(model.open.key, !open);
              }}
              label={<LaneTitle lane={lane} showProject={showProject} />}
              // 送る前の新しいチャット（下書き。New Chat）も 1 つと数える（サイドバーのグループの見出しと同じ）
              count={lane.chats.length + lane.drafts.length}
              actions={actions?.(lane)}
              className={cx(head.className, actions && "board-lane-head-actions")}
              style={head.style}
              onContextMenu={(e: React.MouseEvent) => {
                e.stopPropagation();
                const task = lane.task && lane.projectId !== undefined ? { projectId: lane.projectId, number: lane.task.number } : null;
                laneMenu.open(e, { place, branch: lane.place?.name ?? null, task, chats: bucketMembers(lane) });
              }}
            />
            {open && (
              <div className={list ? "lane-list" : "board-columns lane-columns"}>
                <RowBudgetScope value={budgets[i]}>{children(model)}</RowBudgetScope>
              </div>
            )}
          </section>
        );
      })}
      {laneMenu.menu && <LaneMenu at={laneMenu.menu.at} {...laneMenu.menu.value} onClose={laneMenu.close} />}
    </div>
  );
}
