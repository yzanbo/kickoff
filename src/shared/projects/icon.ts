// プロジェクトのアイコン（印の中身）の決まり。コア（ルートの確かめ）と画面（入力欄・印）で同じ数え方にする（ずれると、画面で入った文字をコアが断る）

/**
 * アイコンの種類（text = 自分で決めた文字・image = 画像）。null は名前の頭文字（既定）。
 * 種類を変えても、もう一方の文字・画像は消さない（戻せば前のものが出る）
 */
export const PROJECT_ICON_KINDS = ["text", "image"] as const;
export type ProjectIconKind = (typeof PROJECT_ICON_KINDS)[number];

/** 欄の選択肢の呼び名（initial = 頭文字。種類が null のとき） */
export const PROJECT_ICON_KIND_LABELS: Record<ProjectIconKind | "initial", string> = { initial: "頭文字", text: "文字", image: "画像" };

/** 文字のアイコンの幅の上限（半角を 1、全角を 2 と数える。全角 1 文字か半角 2 文字まで） */
export const ICON_TEXT_MAX_WIDTH = 2;

/** 画像のアイコンの一辺（px。16px・20px・28px の印を、画面の細かさが 3 倍でも粗く見せない大きさ） */
export const ICON_IMAGE_SIZE = 128;

/** 範囲を選び直すために持つ元の画像の長い辺の上限（px） */
export const ICON_SOURCE_MAX_SIDE = 1024;

/** 画像を選ぶ欄で受ける形式（コアには描き直した PNG と WebP だけが届く） */
export const ICON_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"] as const;

/** 切り抜きの範囲（元の画像の px。左上と一辺。正方形） */
export interface IconCrop {
  x: number;
  y: number;
  size: number;
}

/** 元の画像と切り抜きの範囲（GET /api/projects/:projectId/icon。範囲を選び直すダイアログが読む） */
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

/** 印の字を 1 段階小さくするか（半角 2 文字。全角 1 文字・半角 1 文字はいまの大きさのまま） */
export const isNarrowPair = (text: string): boolean => iconGraphemes(text).length >= 2;
