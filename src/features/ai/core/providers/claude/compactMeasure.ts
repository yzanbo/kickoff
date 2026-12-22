// Claude Code の自動圧縮の枠・始まる位置・有効か（getContextUsage）を読んで知らせる。
// 既定の枠は Claude Code の都合（モデル・会話の長さ・利用者の設定）で変わるので、計算せずに読む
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

/** 答えから要る値を取り出す（CLI は SDK と別に更新されうるので形を確かめ、枠か有効かが読めなければ null） */
function measureOf(raw: Awaited<ReturnType<Query["getContextUsage"]>>): ClaudeCompactMeasure | null {
  const window = positive(raw.rawMaxTokens);
  if (window === null || typeof raw.isAutoCompactEnabled !== "boolean") return null;
  return { window, threshold: positive(raw.autoCompactThreshold), enabled: raw.isAutoCompactEnabled, model: raw.model || null };
}

/**
 * 読む所。作業の初め（init）と圧縮の区切りのあとに refresh を呼ぶ（40 万トークンを超えて再開した会話では、枠が圧縮するまで広がり、圧縮で戻るため）。
 * 待たせずに裏で読み、読めなければ知らせない（作業は続ける）
 */
export function createCompactMeasure(q: Pick<Query, "getContextUsage">, onMeasure: (measure: ClaudeCompactMeasure) => void) {
  // 読みが重なったら、最後に始めた読みの答えだけを使う（圧縮の前の枠で戻さない）
  let reads = 0;
  let stopped = false;
  const read = async () => {
    const mine = ++reads;
    // summary は最後の応答と手元の見積もりで答える（full は数えるための通信をする）
    const raw = await q.getContextUsage({ detail: "summary" });
    const measure = stopped || mine !== reads ? null : measureOf(raw);
    if (measure) onMeasure(measure);
  };
  return {
    refresh: () => void read().catch(() => {}),
    stop() {
      stopped = true;
    },
  };
}
