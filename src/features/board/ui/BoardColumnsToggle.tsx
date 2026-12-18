import { CircleDot, ClipboardList, Folder } from "lucide-react";
import { NO_TASK_LABEL, TASK_PHASE_LABELS, TASK_PHASES } from "@shared/chat/chatTask";
import { useBoard } from "./BoardContext";
import { columnsOn, toggleColumns, type ColumnToggle } from "./layout";
import { ToggleButtons } from "./ToggleButtons";

/** 「タスクの状態」で分けたときの列（状態の大グループを流れの順に並べ、最後にタスクなし。説明の文に並べる） */
const TASK_STATE_COLUMNS = [...TASK_PHASES.map((p) => TASK_PHASE_LABELS[p]), NO_TASK_LABEL].join("・");

/**
 * ボードの列の分け方。「グループ」「状態」「タスクの状態」をそれぞれオン・オフする（全プロジェクトのボードとプロジェクトのボードに置く）:
 * 状態だけ = 下書き・作業中・回答待ち・未読・既読・失敗の列 / グループだけ = グループの列（カードをドラッグしてグループを移す）/
 * 両方 = グループの列の中を状態で小分け（グループ×状態）/ どちらもオフ = 下書きもチャットも状態で分けずに 1 つの並び。
 * 「タスクの状態」は、つないだタスクの状態の大グループ（5 つを流れの順に）とタスクなしの列（グループ・状態とは一緒に分けない。カードを落としても状態は変わらない）。
 * 覚える値は見え方の columns（state / groups / groupsState / none / taskState。オン・オフとの読み替えは layout.ts の toggleColumns）。
 * groups でなければ「グループ」を出さない（全プロジェクトのボードはレーンがプロジェクトのときだけ。グループはプロジェクトごとのもの。
 * プロジェクトのボードはボードのときだけ。リストではレーンの「グループ」と同じ見た目になるため）。
 * 出さないときに「グループ」を覚えていれば、状態をオンにした形で出す
 */
export function BoardColumnsToggle() {
  const { kind, view, patch, layout } = useBoard();
  const allProjects = kind === "all";
  const groups = layout.groupsAvailable;
  const { groups: groupOn, state: stateOn, taskState: taskOn } = columnsOn(view.columns, groups);
  const toggle = (key: ColumnToggle) => patch({ columns: toggleColumns(view.columns, groups, key) });
  return (
    <ToggleButtons<ColumnToggle>
      className="view-toggle"
      label="列の分け方"
      onToggle={toggle}
      // 並びは グループ | 状態 | タスクの状態（グループを出さないボードでは グループ を除く）
      options={[
        ...(groups
          ? [
              {
                key: "groups" as const,
                label: "グループ",
                icon: Folder,
                on: groupOn,
                tip: allProjects
                  ? "プロジェクトごとにグループの列に分ける（押すたびにオン・オフ。カードをドラッグしてグループを移す）"
                  : "グループを列にして縦に並べる（押すたびにオン・オフ。カードをドラッグしてグループを移す）",
              },
            ]
          : []),
        { key: "state", label: "状態", icon: CircleDot, on: stateOn, tip: "状態（作業中・回答待ち・未読・既読・失敗）で分ける（押すたびにオン・オフ。グループと両方オンなら、グループの列の中を状態で分ける）" },
        {
          key: "taskState",
          label: "タスクの状態",
          icon: ClipboardList,
          on: taskOn,
          tip: `つないだタスクの状態の大グループで列（${TASK_STATE_COLUMNS}）に分ける（押すたびにオン・オフ。グループ・状態とは一緒に分けない。カードを落としても状態は変わらない）`,
        },
      ]}
    />
  );
}
