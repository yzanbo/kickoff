// 探すときの名前（画面などの名前と、ほかの言い方）。持ち主の機能が src/shared/<機能>/ に as const で置き、画面の登録・⌘K・AI の探すツールが同じものを読む

/**
 * label は画面の文言。words は探すときのほかの言い方（漢字の名前の読み・ローマ字・英語・近い言葉）。
 * ひらがなとカタカナ・全角と半角は照合（./nameMatch.ts）がそろえるので、カタカナの名前の読みは書かなくてよい
 */
export interface SearchName {
  label: string;
  words: readonly string[];
}
