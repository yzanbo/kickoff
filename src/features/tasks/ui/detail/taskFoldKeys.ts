// タスク詳細のリスト・回・各行の開閉を独立して保存するためのキー（useFold("tasks", key) に渡す）。
// プロジェクト・タスク・項目の ID で一意にし、親の開閉や項目の追加・並べ替えでほかの開閉が変わらないようにする
import type { ReviewSide } from "@shared/tasks/reviews";

const taskPrefix = (projectId: number, number: number) => `t:${projectId}:${number}`;

/** ステップのリスト（実装 N・修正 N はリストの ID。taskStepsModel.ts の StepListView の key）の開閉キー */
export const stepListFoldKey = (projectId: number, number: number, listKey: string): string => `${taskPrefix(projectId, number)}:steps:${listKey}`;

/** ステップ 1 行の開閉キー（安定 ID で保持するため並べ替えで変わらない） */
export const stepRowFoldKey = (projectId: number, number: number, stepId: number): string => `${taskPrefix(projectId, number)}:step:${stepId}`;

/** レビューの回（側ごとの 1 回目・2 回目…）の開閉キー */
export const reviewRoundFoldKey = (projectId: number, number: number, side: ReviewSide, reviewNumber: number): string => `${taskPrefix(projectId, number)}:rev:${side}-${reviewNumber}`;

/** レビューの観点 1 行の開閉キー（観点の ID で。ステップの ID と別の数なので、ステップの行と分ける） */
export const viewpointRowFoldKey = (projectId: number, number: number, viewpointId: number): string => `${taskPrefix(projectId, number)}:viewpoint:${viewpointId}`;

/** 手動登録の指摘・レビューのファイルの開閉キー（仕様レビューと実装後レビューの欄に 1 つずつ） */
export const reviewSpecialFoldKey = (projectId: number, number: number, side: ReviewSide, kind: "manual" | "legacy-files"): string => `${taskPrefix(projectId, number)}:rev:${side}:${kind}`;

/** 1 行に畳んだまとまり（済んだ指摘・済んだステップ・観点）の開閉キー（listKey = 並べている所。回の部分・手動登録・リスト） */
export const doneFoldKey = (projectId: number, number: number, kind: "findings" | "steps" | "viewpoints", listKey: string): string =>
  `${taskPrefix(projectId, number)}:done:${kind}:${listKey}`;

/** レビュー指摘 1 行の開閉キー（scope ごとに独立させ、同じ指摘が複数回に出ても開閉が干渉しない） */
export const findingRowFoldKey = (projectId: number, number: number, scope: string, findingId: number): string =>
  `${taskPrefix(projectId, number)}:finding:${scope}:${findingId}`;
