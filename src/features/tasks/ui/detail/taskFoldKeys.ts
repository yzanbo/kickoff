// タスク詳細の欄・回・リスト・各行の開閉を独立して保存するためのキー（useFold("tasks", key) に渡す）。
// プロジェクト・タスク・回・項目の ID で一意にし、親の開閉や項目の追加・並べ替えでほかの開閉が変わらないようにする
import type { StepKind } from "@shared/tasks/steps";

export type TaskDetailSection = "steps" | "reviews" | "github";

const taskPrefix = (projectId: number, number: number) => `t:${projectId}:${number}`;

/** 欄（ステップ・レビュー指摘・GitHub）の開閉キー */
export const taskSectionFoldKey = (projectId: number, number: number, section: TaskDetailSection): string => `${taskPrefix(projectId, number)}:sec:${section}`;

/** 実装の回（1 回目・2 回目…）の開閉キー */
export const implRoundFoldKey = (projectId: number, number: number, round: number): string => `${taskPrefix(projectId, number)}:round:${round}`;

/** 実装ステップ / レビューの観点リストの開閉キー */
export const stepListFoldKey = (projectId: number, number: number, round: number, kind: StepKind): string => `${taskPrefix(projectId, number)}:list:${round}:${kind}`;

/** ステップ・観点 1 行の開閉キー（安定 ID で保持するため並べ替えで変わらない） */
export const stepRowFoldKey = (projectId: number, number: number, stepId: number): string => `${taskPrefix(projectId, number)}:step:${stepId}`;

/** レビューの回（1 回目・2 回目…）の開閉キー */
export const reviewRoundFoldKey = (projectId: number, number: number, reviewNumber: number): string => `${taskPrefix(projectId, number)}:rev:${reviewNumber}`;

/** 手動登録の指摘・過去のレビュー資料の開閉キー */
export const reviewSpecialFoldKey = (projectId: number, number: number, kind: "manual" | "legacy-files"): string => `${taskPrefix(projectId, number)}:rev:${kind}`;

/** レビュー指摘 1 行の開閉キー（scope ごとに独立させ、同じ指摘が複数回に出ても開閉が干渉しない） */
export const findingRowFoldKey = (projectId: number, number: number, scope: string, findingId: number): string =>
  `${taskPrefix(projectId, number)}:finding:${scope}:${findingId}`;
