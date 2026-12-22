// 自動圧縮の上限（チャットの選択 auto_compact_tokens。トークン数。null = その AI・モデルの既定）と、圧縮が始まる位置の決まり。コアと画面で共通。
// AI の側の余白・割合が変わったら、直すのはこのファイルの定数だけ
import type { ProviderId } from "@shared/settings/types";
import { providerCan } from "./providers";

/** 選べるいちばん小さい量（Claude Code の設定 autoCompactWindow の下限に合わせる。ほかの AI も同じ） */
export const AUTO_COMPACT_TOKENS_MIN = 100_000;
/** 受け付けるいちばん大きい量（打ち間違いを止めるだけの上限。モデルの上限を超えた分は、渡すときに収める） */
export const AUTO_COMPACT_TOKENS_MAX = 10_000_000;
/** 画面で選べる量（これ以外の値が保存されていれば、欄はその値も並べる） */
export const AUTO_COMPACT_CHOICES = [100_000, 150_000, 200_000, 300_000, 400_000, 500_000, 600_000, 800_000, 1_000_000] as const;

/** Claude Code が枠の終わりに残す余白（圧縮は 枠 − この量 で始まる） */
const CLAUDE_BUFFER = 33_000;
/** Codex は元の上限の 90% で始め、Kickoff には元の上限の 95% を知らせる。知らされた上限に対する割合 */
const CODEX_RATIO = 18 / 19;
/** Copilot が、指定のないときに圧縮を始める割合 */
const COPILOT_RATIO_DEFAULT = 0.8;
/** Copilot で圧縮を始めさせる、いちばん遅い割合（0.95 で会話を止めて圧縮を待つので、その手前） */
const COPILOT_RATIO_MAX = 0.94;

/** その AI で使える値に直す（上限を渡せない AI では、保存した値が残っていても既定） */
export function fitAutoCompactTokens(provider: ProviderId, tokens: number | null): number | null {
  return providerCan(provider, "auto_compact_window") ? tokens : null;
}

/** Copilot に渡す、圧縮を始める割合（limit = モデルの一覧の上限） */
export function copilotCompactRatio(tokens: number, limit: number): number {
  return Math.min(tokens / limit, COPILOT_RATIO_MAX);
}

/** 位置を決める材料 */
export interface AutoCompactFacts {
  provider: ProviderId;
  /** 選んだ量（null = 既定） */
  tokens: number | null;
  /** AI が知らせたコンテキストの上限（null = まだ分からない） */
  window: number | null;
  /** 選んだモデル（null = その AI の既定） */
  model: string | null;
  /** モデルの一覧の上限（undefined = 一覧を読み終えていない・null = 一覧から分からない） */
  limit: number | null | undefined;
  /** AI から読んだ実測（まだなければ null。window は圧縮の枠、threshold は圧縮が始まる量） */
  measured: { window: number; threshold: number | null; enabled: boolean } | null;
}

/** 自動圧縮が始まる位置 */
export interface AutoCompactPoint {
  /** 始まるトークン数（分からなければ null） */
  at: number | null;
  /** 位置の根拠（measured = AI から読んだ・setting = 選んだ量から計算した・estimate = AI の既定からの目安） */
  source: "measured" | "setting" | "estimate" | null;
  /**
   * 添える注記（文は画面が作る）。disabled = AI の側で切られている・overridden = ほかの設定が効いていて選んだ量と違う・capped = モデルの上限に収めた・
   * pending = 次のやり取りで分かる・needs_model = モデルを選ぶまで渡せない・unknown_limit = モデルの上限が分からず渡せない
   */
  note: "disabled" | "overridden" | "capped" | "pending" | "needs_model" | "unknown_limit" | null;
}

const NO_POINT: AutoCompactPoint = { at: null, source: null, note: null };

const claudeStart = (window: number) => Math.max(0, window - CLAUDE_BUFFER);

/** 選んだ量を、いちばん遅い位置に収める */
const within = (tokens: number, latest: number): AutoCompactPoint => ({ at: Math.min(tokens, Math.round(latest)), source: "setting", note: tokens > latest ? "capped" : null });

/** AI の既定の目安（上限が分からなければ位置なし） */
const estimate = (window: number | null, ratio: number, note: AutoCompactPoint["note"] = null): AutoCompactPoint =>
  window === null ? { ...NO_POINT, note } : { at: Math.round(window * ratio), source: "estimate", note };

function claudePoint({ tokens, window, measured }: AutoCompactFacts): AutoCompactPoint {
  if (measured && !measured.enabled) return { ...NO_POINT, note: "disabled" };
  // 選んだ量をモデルの上限に収めた枠（既定・上限が分からないときは比べるものがないので null）
  const picked = tokens === null || window === null ? null : { window: Math.min(tokens, window), capped: tokens > window };
  const note = picked?.capped ? "capped" : null;
  if (measured) {
    const at = measured.threshold ?? claudeStart(measured.window);
    return { at, source: "measured", note: picked && measured.window !== picked.window ? "overridden" : note };
  }
  return picked ? { at: claudeStart(picked.window), source: "setting", note } : { ...NO_POINT, note: "pending" };
}

function copilotPoint({ tokens, window, model, limit }: AutoCompactFacts): AutoCompactPoint {
  if (tokens === null) return estimate(window, COPILOT_RATIO_DEFAULT);
  if (model === null) return estimate(window, COPILOT_RATIO_DEFAULT, "needs_model");
  if (limit === undefined) return NO_POINT;
  return limit === null ? estimate(window, COPILOT_RATIO_DEFAULT, "unknown_limit") : within(tokens, limit * COPILOT_RATIO_MAX);
}

/** AI ごとの位置の決まり（null = 上限を渡せない AI。できることの表の auto_compact_window とそろえる） */
const AUTO_COMPACT_RULES: Record<ProviderId, ((facts: AutoCompactFacts) => AutoCompactPoint) | null> = {
  claude: claudePoint,
  codex: ({ tokens, window }) => (tokens === null || window === null ? estimate(window, CODEX_RATIO) : within(tokens, window * CODEX_RATIO)),
  // 既定の位置は公開されていないので、目安も出さない
  gemini: ({ tokens, window }) => (tokens === null || window === null ? NO_POINT : within(tokens, window)),
  copilot: copilotPoint,
  cursor: null,
};

/** 自動圧縮が始まる位置（上限を渡せない AI は位置も注記もなし） */
export const autoCompactPoint = (facts: AutoCompactFacts): AutoCompactPoint => AUTO_COMPACT_RULES[facts.provider]?.(facts) ?? NO_POINT;

/** 選択肢に添える、始まる位置（選んだ量より手前で始まる Claude Code だけ。ほかの AI は null）。window が分からなければ、選んだ量だけで計算する */
export function autoCompactChoiceAt(provider: ProviderId, tokens: number, window: number | null): number | null {
  return provider === "claude" ? claudeStart(window === null ? tokens : Math.min(tokens, window)) : null;
}
