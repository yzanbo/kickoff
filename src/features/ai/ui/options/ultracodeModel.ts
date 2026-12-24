// ultracode の欄（チャット欄の「推論の深さ」のメニュー・タスクの「頼むチャットの AI」）の、出し方と文の計算
import type { UltracodeSupport } from "@shared/ai/ultracode";
import { WORKFLOW_SIZE_LABELS, WORKFLOW_SIZES, type WorkflowSize } from "@shared/settings/types";

/** 欄の出し方 */
export interface UltracodeView {
  /** 使えない理由（使える・分からないなら null） */
  block: string | null;
  /** 切り替えられるか。使えなくても、オンのままならオフにだけはできる */
  canToggle: boolean;
  /** 規模の欄を出すか（使えない間は、選んでも効かないので出さない） */
  showSize: boolean;
}

/**
 * 欄の出し方。available は Claude Code に聞いた答え（聞いている途中・聞けなければ null）で、モデルが対応していると分かっているときだけ見る
 * （対応が分からないモデルでは、使えない理由がモデルなのか設定なのかを言えないため。送ったあとの知らせに任せる）
 */
export function ultracodeViewOf({ support, on, available }: { support: UltracodeSupport; on: boolean; available: boolean | null }): UltracodeView {
  const block = support === "unsupported" ? "このモデルは対応していません" : support === "supported" && available === false ? "ワークフローが無効になっています" : null;
  return { block, canToggle: block === null || on, showSize: on && block === null };
}

/** 規模の選択肢（空文字は「既定」= 指定しない） */
export const WORKFLOW_SIZE_OPTIONS: { value: WorkflowSize | ""; label: string }[] = [
  { value: "", label: "既定" },
  ...WORKFLOW_SIZES.map((value) => ({ value, label: WORKFLOW_SIZE_LABELS[value] })),
];

/** 規模ごとの、サブエージェントの数の目安（Claude Code の設定 workflowSizeGuideline の説明と同じ数） */
const WORKFLOW_SIZE_HINTS: Record<WorkflowSize, string> = {
  small: "サブエージェント 5 未満が目安",
  medium: "サブエージェント 10 未満が目安",
  large: "サブエージェント 50 未満が目安",
  unrestricted: "サブエージェントの数の目安を決めない",
};

/** 選んだ規模の説明 */
export const workflowSizeHint = (size: WorkflowSize | null): string => (size === null ? "Claude Code の設定に従う" : WORKFLOW_SIZE_HINTS[size]);
