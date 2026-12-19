// サイドバーで出すプロジェクトと、保存してよい値の決め方（純粋。useProjectNav が使う）
import { isMoveTargetProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";

/** 出すプロジェクトの位置と、保存する値 */
export interface CurrentPick {
  /** 出すプロジェクトの、並びの中の位置（並びが空なら 0） */
  index: number;
  /** 保存する値（undefined = 保存しない）。useProjectNav は、これが替わったときだけ、保存の値と違えば書く */
  save: number | undefined;
}

/**
 * サイドバーで出すプロジェクトと保存する値: 出すのは、選んでいるもの chosen（覚え・開いた画面・利用者が選んだもの）が並び ordered にあればそれ、
 * なければ fallbackId（利用者のプロジェクトの先頭 firstTargetOf）、それもなければ並びの先頭。
 * 選んでいるものを出しているときは保存する。自動で選んだものは、並びの元（プロジェクト・チャット・回答待ち・下書き）がすべて届いてから（ready）、
 * チャットを移せる先（しまったプロジェクトでない）のときだけ保存する
 * （保存の値は ⌘N の作成先で、ほかのウィンドウのサイドバーも選び直すので、途中の並びの先頭やしまったプロジェクトを書かない）
 */
export function pickCurrent(ordered: readonly Project[], chosen: number | undefined, fallbackId: number | undefined, ready: boolean): CurrentPick {
  const picked = ordered.findIndex((p) => p.id === chosen);
  if (picked >= 0) return { index: picked, save: ordered[picked].id };
  const index = Math.max(0, ordered.findIndex((p) => p.id === fallbackId));
  const current = ordered.at(index);
  return { index, save: current && ready && isMoveTargetProject(current) ? current.id : undefined };
}
