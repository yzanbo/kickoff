// 推論の深さの決まり（コア・画面・スマホで同じ）: 名前の見分けと、モデルが持たない深さの寄せ方
import { EFFORT_LEVELS, type EffortLevel } from "@shared/settings/types";

/** Kickoff の知っている推論の深さの名前か（AI が知らせた値・設定の値を読むとき） */
export const isEffortLevel = (value: unknown): value is EffortLevel => typeof value === "string" && (EFFORT_LEVELS as readonly string[]).includes(value);

/**
 * そのモデルで実際に使う深さ: 持つならそのまま、持たなければ持つ中で選んだものより浅いうちのいちばん深いもの（Max のないモデルの Max は Extra high など）、
 * それもなければいちばん浅いもの。efforts は AI が出した値の一覧（Kickoff の知らない値は飛ばす）。一覧が空（深さを選べないモデル・分からない）ならそのまま。
 * 画面のバッジ（runSpec）と、AI に送るとき（Codex・ACP）が同じ寄せ方をする（表示と実際がずれないように）
 */
export function effortWithin(level: EffortLevel, efforts: readonly string[]): EffortLevel {
  const known = EFFORT_LEVELS.filter((l) => efforts.includes(l));
  if (known.length === 0 || known.includes(level)) return level;
  return known.filter((l) => EFFORT_LEVELS.indexOf(l) < EFFORT_LEVELS.indexOf(level)).at(-1) ?? known[0];
}
