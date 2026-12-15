// 秘密の伏せ字・検索とカーソルによる一時表示・AI 引用の伏せ字・前の中身との行差分の純粋計算モデル
import { findSecretSpans, maskSecretText, maskSelectionText, type SecretSpan } from "@shared/aiConfig/secrets";
import type { AiConfigFormat } from "@shared/aiConfig/types";
import type { DiffLine } from "@/foundation/ui/diff/diffModel";

/**
 * いま伏せて表示すべき範囲を返す。
 * - revealedAll（👁 で表示中）ならすべて見せる（空配列）
 * - fromFind（⌘F の検索でカーソルが移動した）なら、カーソルが当たっていても伏せたままにする
 * - それ以外で利用者がカーソルを入れたスパンだけは編集できるよう一時的に見せる
 */
export function hiddenSpansForCursor(
  spans: readonly SecretSpan[],
  cursorOffset: number | null,
  revealedAll: boolean,
  fromFind: boolean,
): SecretSpan[] {
  if (revealedAll) return [];
  if (fromFind || cursorOffset === null) return [...spans];
  return spans.filter((s) => !(cursorOffset >= s.start && cursorOffset <= s.end));
}

/** 1 始まりの行番号 [fromLine, toLine] の文字範囲 [start, end) を計算する */
export function lineRangeToOffsets(content: string, fromLine: number, toLine: number): { start: number; end: number } {
  const lines = content.split("\n");
  const startLine = Math.max(1, Math.min(fromLine, lines.length));
  const endLine = Math.max(startLine, Math.min(toLine, lines.length));
  let start = 0;
  for (let i = 0; i < startLine - 1; i++) start += lines[i]!.length + 1;
  let end = start;
  for (let i = startLine - 1; i < endLine; i++) {
    end += lines[i]!.length + (i < endLine - 1 ? 1 : 0);
  }
  return { start, end };
}

/** 選んだ行のコードを AI に渡す引用用に伏せ字化する（maskSecrets が false ならそのまま返す） */
export function quoteMaskedLines(
  fullContent: string,
  format: AiConfigFormat,
  fromLine: number,
  toLine: number,
  maskSecrets: boolean,
): string {
  const { start, end } = lineRangeToOffsets(fullContent, fromLine, toLine);
  if (!maskSecrets) return fullContent.slice(start, end);
  const spans = findSecretSpans(fullContent, format);
  return maskSelectionText(fullContent, spans, start, end);
}

/**
 * 前の中身（oldText）といまの中身（newText）の行単位の差分を DiffLine[] で作る。
 * すべてのプロジェクトの分で revealed=false のときは、伏せ字にした上で差分を計算するので、値が変わったことは行の色で分かる
 */
export function buildSnapshotDiffLines(
  oldText: string,
  newText: string,
  format: AiConfigFormat,
  maskSecrets: boolean,
  revealed: boolean,
): DiffLine[] {
  const rawOld = oldText.split("\n");
  const rawNew = newText.split("\n");
  const shownOld = (maskSecrets && !revealed ? maskSecretText(oldText, findSecretSpans(oldText, format)) : oldText).split("\n");
  const shownNew = (maskSecrets && !revealed ? maskSecretText(newText, findSecretSpans(newText, format)) : newText).split("\n");

  // 元の値で行の一致を判定し、表示文字列だけ伏せ字にする（秘密の値が変わった行も正しく del + add になる）
  const n = rawOld.length;
  const m = rawNew.length;
  // 大きいファイルでも軽く動くよう、先頭・末尾の共通部分を先に削る
  let head = 0;
  while (head < n && head < m && rawOld[head] === rawNew[head]) head++;
  let tail = 0;
  while (tail < n - head && tail < m - head && rawOld[n - 1 - tail] === rawNew[m - 1 - tail]) tail++;

  const out: DiffLine[] = [];
  for (let i = 0; i < head; i++) {
    out.push({ type: "context", text: shownNew[i]!, oldNo: i + 1, newNo: i + 1 });
  }
  const midOld = rawOld.slice(head, n - tail);
  const midNew = rawNew.slice(head, m - tail);
  // 中間部が十分小さければ LCS、大きければブロック置換として扱う
  if (midOld.length * midNew.length <= 200_000) {
    const dp: Uint32Array[] = Array.from({ length: midOld.length + 1 }, () => new Uint32Array(midNew.length + 1));
    for (let i = midOld.length - 1; i >= 0; i--) {
      for (let j = midNew.length - 1; j >= 0; j--) {
        dp[i]![j] = midOld[i] === midNew[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midOld.length || j < midNew.length) {
      if (i < midOld.length && j < midNew.length && midOld[i] === midNew[j]) {
        out.push({ type: "context", text: shownNew[head + j]!, oldNo: head + i + 1, newNo: head + j + 1 });
        i++;
        j++;
      } else if (i < midOld.length && (j >= midNew.length || dp[i + 1]![j]! >= dp[i]![j + 1]!)) {
        out.push({ type: "del", text: shownOld[head + i]!, oldNo: head + i + 1 });
        i++;
      } else {
        out.push({ type: "add", text: shownNew[head + j]!, newNo: head + j + 1 });
        j++;
      }
    }
  } else {
    for (let i = 0; i < midOld.length; i++) out.push({ type: "del", text: shownOld[head + i]!, oldNo: head + i + 1 });
    for (let j = 0; j < midNew.length; j++) out.push({ type: "add", text: shownNew[head + j]!, newNo: head + j + 1 });
  }
  for (let k = 0; k < tail; k++) {
    const oi = n - tail + k;
    const ni = m - tail + k;
    out.push({ type: "context", text: shownNew[ni]!, oldNo: oi + 1, newNo: ni + 1 });
  }
  return out;
}
