// プロジェクトの信頼の型（コア・画面・スマホで同じ）。リポジトリ（作業場所）の AI の設定（フック・MCP サーバー・プラグイン）を、
// 利用者が信頼したプロジェクトでだけ動かす。信頼はプロジェクトごとに 1 回で、MCP だけは名前で覚え、増えた名前を聞き直す
import type { ProviderId } from "@shared/settings/types";

/** 信頼の状態（表 project_trust の trust。行がない = 未確認は null） */
export const TRUST_STATES = ["trusted", "untrusted"] as const;
export type TrustState = (typeof TRUST_STATES)[number];

/** 状態の呼び名（行がない状態は UNCONFIRMED_LABEL） */
export const TRUST_STATE_LABELS: Record<TrustState, string> = { trusted: "信頼済み", untrusted: "信頼していない" };
export const UNCONFIRMED_LABEL = "未確認";

/** 増えた MCP への答え（表 project_trust_mcps の answer） */
export const MCP_ANSWERS = ["use", "skip"] as const;
export type McpAnswer = (typeof MCP_ANSWERS)[number];
export const MCP_ANSWER_LABELS: Record<McpAnswer, string> = { use: "使う", skip: "使わない" };

/**
 * 聞くきっかけにする AI の設定の置き場（作業場所の直下。どれかがあれば、未確認のプロジェクトで聞く）。
 * 中身を読み分けて「動く設定があるか」で決めると、各 CLI が新しい仕組みを足したときに見落とすので、置き場があるかで決める
 * （例外は、Claude Code が作る内部のフォルダだけの .claude。core/scan.ts の isOnlyClaudeInternal）
 */
export const CONFIG_PLACES = [".claude", ".mcp.json", ".codex", ".agents"] as const;
export type ConfigPlace = (typeof CONFIG_PLACES)[number];

/** 見つけたコマンド（フックのほか、statusLine・notify など決まった時に動くもの） */
export interface FoundHook {
  /** 書いてある設定ファイル（作業場所からの相対パス） */
  file: string;
  /** それを動かす AI */
  provider: ProviderId;
  /** きっかけ（PreToolUse など。フックの外のコマンドは設定のキー） */
  event: string;
  /** 当てるツールの条件（なければ null） */
  matcher: string | null;
  /** 動かすコマンド（http のフックは URL） */
  command: string;
}

/** 見つけた MCP サーバー（覚える鍵は file と name） */
export interface FoundMcp {
  file: string;
  provider: ProviderId;
  name: string;
  /** 起動するコマンド（引数をつないだもの）か URL（読めなければ null） */
  command: string | null;
}

/** 見つけたプラグイン（中のフック・MCP は、CLI がプラグインを入れるまで分からない） */
export interface FoundPlugin {
  file: string;
  provider: ProviderId;
  name: string;
}

/** 作業場所の AI の設定（置き場の設定ファイルを読むだけで、何も動かさない） */
export interface FoundConfig {
  /** 見つけた置き場（空なら聞かない） */
  places: ConfigPlace[];
  hooks: FoundHook[];
  mcps: FoundMcp[];
  plugins: FoundPlugin[];
  /** 置き場の中のそのほかのファイル（スキル・コマンドなど。作業場所からの相対パス。FOUND_FILES_MAX まで） */
  files: string[];
  /** ファイルが多くて files に入りきらなかった */
  more_files: boolean;
  /** 読めなかった設定ファイル（壊れた JSON・TOML・大きすぎる。中身は分からない） */
  unreadable: string[];
}

/** そのほかのファイルを並べる数の上限 */
export const FOUND_FILES_MAX = 50;

/** 覚えた MCP の答え（プロジェクトごと。鍵は file と name） */
export interface McpDecision {
  file: string;
  name: string;
  answer: McpAnswer;
  decided_at: string;
}

/** プロジェクトの信頼（未確認は trust と decided_at が null） */
export interface ProjectTrust {
  project_id: number;
  trust: TrustState | null;
  decided_at: string | null;
  mcps: McpDecision[];
}

