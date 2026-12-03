// プロジェクトのアイコン（印の中身）の決まり。コア（受け口の確かめ）と画面（入力欄・印）で同じ数え方にする（ずれると、画面で入った文字をコアが断る）

/**
 * アイコンの種類（text = 自分で決めた文字・image = 画像）。null は名前の頭文字（既定）。
 * 種類を変えても、もう一方の文字・画像は消さない（戻せば前のものが出る）
 */
export const PROJECT_ICON_KINDS = ["text", "image"] as const;
export type ProjectIconKind = (typeof PROJECT_ICON_KINDS)[number];

/** 文字のアイコンの幅の上限（半角を 1、全角を 2 と数える。全角 1 文字か半角 2 文字まで） */
const ICON_TEXT_MAX_WIDTH = 2;

/** 切り抜きの範囲（元の画像の px。左上と一辺。正方形） */
export interface IconCrop {
  x: number;
  y: number;
  size: number;
}

/** 元の画像と切り抜きの範囲（GET /api/projects/:projectId/icon。範囲を選び直す窓が読む） */
export interface ProjectIconInfo {
  crop: IconCrop;
  /** 画像を保存した時刻（画像の URL に付けて、古い覚えを使わないようにする） */
  image_at: string;
}

/** 半角と数える字（ASCII の見える字と空白・半角カナ）。ほかは全角・絵文字・幅の曖昧な字（①・○・ギリシャ文字など）として 2 と数える */
const NARROW = /^[ -~｡-ﾟ]$/u;

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

/** 見た目の 1 文字ずつ（🇯🇵・👨‍👩‍👧 のように組み合わせた絵文字も 1 文字） */
export const iconGraphemes = (text: string): string[] => Array.from(segmenter.segment(text), (s) => s.segment);

/** 文字の幅（半角 1・全角 2 の合計） */
export const iconTextWidth = (text: string): number => iconGraphemes(text).reduce((sum, g) => sum + (NARROW.test(g) ? 1 : 2), 0);

/** アイコンにできる文字か（前後の空白を除いて 1 文字以上、幅が上限まで） */
export function isIconText(text: string): boolean {
  const trimmed = text.trim();
  return trimmed !== "" && trimmed === text && iconTextWidth(text) <= ICON_TEXT_MAX_WIDTH;
}

/** 入力を上限の幅までで切る（打った・貼った文字のうち、入る分だけ残す。前の空白は除く） */
export function clampIconText(text: string): string {
  let width = 0;
  let out = "";
  for (const g of iconGraphemes(text.trimStart())) {
    const w = NARROW.test(g) ? 1 : 2;
    if (width + w > ICON_TEXT_MAX_WIDTH) break;
    width += w;
    out += g;
  }
  return out;
}

/** 印の字を 1 段小さくするか（半角 2 文字。全角 1 文字・半角 1 文字はいまの大きさのまま） */
export const isNarrowPair = (text: string): boolean => iconGraphemes(text).length >= 2;
