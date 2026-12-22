// Claude Code の自動圧縮の枠・始まる位置・有効か（getContextUsage）を読んで知らせる。
// 既定の枠は Claude Code の都合（モデル・会話の長さ・利用者の設定）で変わるので、計算せずに読む
import { nextCompactWindow } from "./internals";
import type { Query } from "./wire";

export interface ClaudeCompactMeasure {
  /** 自動圧縮の枠（トークン数。圧縮はこの手前で始まる） */
  window: number;
  /** 圧縮が始まる位置（知らせがなければ null） */
  threshold: number | null;
  enabled: boolean;
  /** メインのモデルの名前（結果の modelUsage のキーと同じ文字列） */
  model: string | null;
}

const positive = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : null);

/**
 * いつ読むか: 作業の初め（init）・メインエージェントの返答のあと・自動の圧縮のあと・手で頼んだ圧縮のあと
 */
type MeasureMoment = "init" | "reply" | "auto_compact" | "manual_compact";

/** 答えから要る値を取り出す（CLI は SDK と別に更新されうるので形を確かめ、枠か有効かが読めなければ null）。次の枠が分かれば、始まる位置もその分だけずらす */
function measureOf(raw: Awaited<ReturnType<Query["getContextUsage"]>>): { measure: ClaudeCompactMeasure; ahead: boolean } | null {
  const current = positive(raw.rawMaxTokens);
  if (current === null || typeof raw.isAutoCompactEnabled !== "boolean") return null;
  const next = positive(nextCompactWindow(raw));
  const window = next ?? current;
  const threshold = positive(raw.autoCompactThreshold);
  return {
    measure: { window, threshold: threshold === null ? null : positive(threshold - current + window), enabled: raw.isAutoCompactEnabled, model: raw.model || null },
    ahead: next !== null,
  };
}

/**
 * 読む所。refresh を呼ぶたびに、待たせずに裏で読む。読めなければ知らせない（作業は続ける）。
 * settled は、次のやり取りの枠として見せてよいか。上限を選んだ作業（picked）ならいつでもよい。既定の枠は最初の返答まで決まらないので、作業の初めと、
 * 返答のない手の圧縮のあとは、次の枠（nextCompactWindow）が分かるときだけ
 */
export function createCompactMeasure(q: Pick<Query, "getContextUsage">, picked: boolean, onMeasure: (measure: ClaudeCompactMeasure, settled: boolean) => void) {
  // 読みが重なったら、最後に始めた読みの答えだけを使う（圧縮の前の枠で戻さない）
  let reads = 0;
  let stopped = false;
  const read = async (moment: MeasureMoment) => {
    const mine = ++reads;
    // summary は最後の応答と手元の見積もりで答える（full は数えるための通信をする）
    const raw = await q.getContextUsage({ detail: "summary" });
    const found = stopped || mine !== reads ? null : measureOf(raw);
    if (found) onMeasure(found.measure, picked || found.ahead || moment === "reply" || moment === "auto_compact");
  };
  const refresh = (moment: MeasureMoment) => void read(moment).catch(() => {});
  const replies = new Set<string>();
  return {
    refresh,
    /** メインエージェントの返答が届いた。既定の枠が決まる 1 回目と、枠そのものが変わる 2 回目のあとに読む（1 つの返答は何件かに分かれて届くので、ID で数える） */
    noteReply(messageId: string) {
      if (replies.size < 2) replies.add(messageId);
      if (replies.has(messageId)) refresh("reply");
    },
    stop() {
      stopped = true;
    },
  };
}
