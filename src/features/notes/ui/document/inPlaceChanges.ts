// ほかで変わったノートを、読んでいた位置を保ったまま新しい中身にするための書き換えの計算（純粋関数）
import { lineDiff } from "@/foundation/ui/lib/lineDiff";

/** 書き換え 1 つ（from・to は前の文の位置。CodeMirror の changes にそのまま渡す） */
export interface InPlaceChange {
  from: number;
  to: number;
  insert: string;
}

/** 行の中の違う所だけの書き換え（同じなら null） */
function lineChange(from: number, before: string, after: string): InPlaceChange | null {
  if (before === after) return null;
  const max = Math.min(before.length, after.length);
  let head = 0;
  while (head < max && before.charCodeAt(head) === after.charCodeAt(head)) head++;
  let tail = 0;
  while (tail < max - head && before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)) tail++;
  return { from: from + head, to: from + before.length - tail, insert: after.slice(head, after.length - tail) };
}

/**
 * before を after にする書き換え（改行はどちらも LF）。同じ行には触らず、変わった行は上から順に 1 行ずつ組にする。
 * 全体が書き換わっても「何行目を読んでいたか」が残るように、まとめて 1 つの書き換えにはしない（まとめると、中の位置はすべてその頭に寄る）。
 * 足す行は直前の行の終わりに入れる（次の行の頭に入れると、その行を読んでいた位置が、足した行の頭にずれる）
 */
export function inPlaceChanges(before: string, after: string): InPlaceChange[] {
  const out: InPlaceChange[] = [];
  // 次に見る行の頭と、直前の行の終わり（先頭なら null）
  let pos = 0;
  let prevEnd: number | null = null;
  let removed: string[] = [];
  let added: string[] = [];
  const pass = (line: string) => {
    prevEnd = pos + line.length;
    pos = prevEnd + 1;
  };
  const flush = () => {
    const pairs = Math.min(removed.length, added.length);
    for (let i = 0; i < pairs; i++) {
      const change = lineChange(pos, removed[i], added[i]);
      if (change) out.push(change);
      pass(removed[i]);
    }
    const more = added.slice(pairs);
    const gone = removed.slice(pairs);
    if (more.length > 0) {
      if (prevEnd === null) out.push({ from: 0, to: 0, insert: `${more.join("\n")}\n` });
      else out.push({ from: prevEnd, to: prevEnd, insert: `\n${more.join("\n")}` });
    } else if (gone.length > 0) {
      const from: number = prevEnd ?? 0;
      for (const line of gone) pos += line.length + 1;
      // 先頭の行を消すときは後ろの改行ごと、ほかは前の改行ごと消す
      out.push({ from, to: prevEnd === null ? pos : pos - 1, insert: "" });
    }
    removed = [];
    added = [];
  };
  // lineDiff は最後の改行を数えないので、1 つ足して「最後の行が空か」の違いも比べる
  for (const d of lineDiff(`${before}\n`, `${after}\n`)) {
    if (d.kind === "del") removed.push(d.text);
    else if (d.kind === "add") added.push(d.text);
    else {
      flush();
      pass(d.text);
    }
  }
  flush();
  return out;
}
