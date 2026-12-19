// 色（Mac の Kickoff のダークの画面に合わせる。いまはダークだけ）。react-native に依らない（純粋な関数の図のページでも使うため）
import type { TaskTurn } from "@shared/chat/chatTask";
import type { StateTone } from "@shared/chat/stateLooks";
import { fillOver, THEME_SURFACES } from "@shared/foundation/theme/surfaces";

/** 地の色はパソコンの面の段階と同じ値（@shared/foundation/theme/surfaces） */
const surfaces = THEME_SURFACES.dark;

export const colors = {
  bg: surfaces.bg,
  elev: surfaces.elev,
  /** 押している間・ボタンの地（浮いた地に乗せの重ねを重ねた色。RN の地は重ねずに不透明な色で塗る） */
  hover: fillOver("dark", "hover", surfaces.elev),
  /** 自分の吹き出し（パソコンの強い塗り） */
  strong: surfaces.strong,
  border: "#363d40",
  text: "#e6e8e9",
  muted: "#9aa3a7",
  accent: "#4aa3df",
  ok: "#4cbb7f",
  ng: "#e0655f",
  warn: "#d9a64a",
  running: "#4aa3df",
  /** 図の 4 番目の紫（パソコンのダークの --chart-4） */
  chart4: "#9085e9",
};

/** 状態の色の役割（@shared/chat/stateLooks の tone）→ 色 */
export const TONE_COLORS: Record<StateTone, string> = { "needs-input": colors.warn, failed: colors.ng, running: colors.running, unread: colors.ok, read: colors.border, draft: colors.muted };

/**
 * タスクの状態のバッジの色（誰の番ごと。パソコンの chat の ChatTaskState.css と同じ割り当て: 人と AI で考えるは図の 4 番目の紫・
 * 人の番は回答待ち・AI の番は作業中・完了は未読と同じ色・取消は灰）
 */
export const TASK_TURN_COLORS: Record<TaskTurn, string> = {
  both: colors.chart4,
  human: colors.warn,
  ai: colors.running,
  done: colors.ok,
  cancelled: colors.muted,
};
