// 入力欄の文の途中に文を差し込む計算（純粋）。定型文の列・⌘K の定型文・/ と @ の候補・右クリックの貼り付けで同じ入れ方にする

/** 文の範囲（start から end の手前まで。選んでいなければ start と end は同じキャレットの位置） */
export interface TextRange {
  start: number;
  end: number;
}

/** text の range を value と置き換えた文と、入れた文の後ろのキャレットの位置（選んだ範囲は置き換え、選んでいなければキャレットの位置に入れる） */
export function spliceText(text: string, range: TextRange, value: string): { text: string; caret: number } {
  return { text: text.slice(0, range.start) + value + text.slice(range.end), caret: range.start + value.length };
}
