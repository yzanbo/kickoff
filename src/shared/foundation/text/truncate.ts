// 長い文を決めた文字数で切る（切ったら末尾に「…」）。1 行の書き出し（カードの 2 行目など）もここ

/** text が max 文字より長ければ、max 文字で切って「…」を付ける（短ければそのまま） */
export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 文の 1 行の書き出し: 改行・続いた空白を 1 つの空白にまとめて前後を詰め、max 文字より長ければ切って「…」を付ける */
export function excerptLine(text: string, max: number): string {
  return truncate(text.replace(/\s+/g, " ").trim(), max);
}
