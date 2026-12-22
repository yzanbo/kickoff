/** ノートの下の入力欄を出したまま、本文に残す高さ（px。本文 6 行ほど）。これより低くなるなら入力欄を畳む */
const MIN_BODY_HEIGHT = 160;

/**
 * 欄が低く、ノートの下の入力欄を出すと本文が足りないか（純粋。高さは px）。
 * body（本文の入れ物）と slot（入力欄の入れ物のいまの高さ。畳めば 0）の和は、畳んでも戻しても変わらないので、畳むと戻すを繰り返さない
 * （本文が 0 まで縮んで入力欄がはみ出したときは和が大きく出るが、どちらの和でも足りないので同じ答えになる）。
 * quick は入力欄の中身の高さ（畳んでいる間も変わらない）
 */
export const isQuickCramped = ({ body, slot, quick }: { body: number; slot: number; quick: number }): boolean => body + slot - quick < MIN_BODY_HEIGHT;
