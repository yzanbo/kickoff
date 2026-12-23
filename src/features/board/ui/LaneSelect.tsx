import { ClipboardList, Folder, FolderGit2, GitBranch, Square, type LucideIcon } from "lucide-react";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import type { BoardLane } from "./layout";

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
