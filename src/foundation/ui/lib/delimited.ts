// 区切りの文（CSV・TSV）を行とセルに分ける（DB の CSV の取り込みと、ノートの CSV・TSV の表で同じ読み方にする）。React に依らない

/**
 * 区切りの文を行とセルに分ける（RFC 4180: "…" で囲めば区切り・改行も含められ、"" は " 1 つ。改行は CRLF・LF・CR。頭の BOM と、終わりの改行は除く）。
 * 囲みを閉じたあとの文字・囲んでいないセルの途中の " は、そのままセルの文字にする（崩れた文でも止めずに読む）。
 * maxRows を渡せば、その数の行を読んだところで止め、まだ続きがあれば more（大きな文を表に出すときに、全部を読まない）
 */
export function parseDelimited(text: string, delimiter: string, maxRows = Number.POSITIVE_INFINITY): { rows: string[][]; more: boolean } {
  const src = text.startsWith("﻿") ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  // いまの行で何か読んだか（囲んだ空のセル "" だけの最後の行も 1 行に数える）
  let started = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      started = false;
      if (rows.length >= maxRows) return { rows, more: i + 1 < src.length };
      continue;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else cell += ch;
    started = true;
  }
  if (started) {
    row.push(cell);
    rows.push(row);
  }
  return { rows, more: false };
}
