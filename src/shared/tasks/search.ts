// タスクの一覧の検索（番号・名前・取消の理由・ステップの文・参考資料のメモ・受け箱の候補の名前で探す。資料の中身はノートの検索で探す）。
// 大文字と小文字・全角と半角は区別しない。空白で区切った言葉がどれも、どれかの文に入っていれば当たり
import { formatTaskNumber } from "@shared/chat/chatTask";

/** 比べる形（大文字と小文字・全角と半角をそろえる） */
const searchKey = (text: string): string => text.normalize("NFKC").toLowerCase();

/** 探す文を言葉に分ける（空白だけなら空。空なら絞り込まない） */
export const queryWords = (query: string): string[] => searchKey(query).split(/\s+/).filter(Boolean);

/** 言葉がどれも、文のどれかに入っているか（言葉ごとに別の文でもよい。null の文は見ない） */
export function matchesWords(words: readonly string[], texts: readonly (string | null)[]): boolean {
  const keys = texts.flatMap((t) => (t ? [searchKey(t)] : []));
  return words.every((w) => keys.some((k) => k.includes(w)));
}

/** タスクの番号の、探す文（「0063」と「63」のどちらでも当たる） */
export const taskNumberTexts = (number: number): string[] => [formatTaskNumber(number), String(number)];
