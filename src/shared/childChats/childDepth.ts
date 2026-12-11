// 子チャットの深さの呼び名（1 = 子・2 = 孫・3 = ひ孫）。子と孫を見分けられるよう、画面のバッジ（一覧の印・タブのバッジ）と、AI に添える文脈で同じ呼び名にする

/** 深さの呼び名（「孫チャット」。ひ孫より深ければ「子チャット（深さ 4）」） */
export function childDepthLabel(depth: number): string {
  if (depth <= 1) return "子チャット";
  if (depth === 2) return "孫チャット";
  if (depth === 3) return "ひ孫チャット";
  return `子チャット（深さ ${depth}）`;
}

/** バッジに出す短い呼び名（子・孫・ひ孫・深さ 4） */
export function childDepthShort(depth: number): string {
  if (depth <= 1) return "子";
  if (depth === 2) return "孫";
  if (depth === 3) return "ひ孫";
  return `深さ ${depth}`;
}
