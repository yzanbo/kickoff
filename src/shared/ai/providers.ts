// AI ごとの表（1 つ）: 名前・CLI・色・印・入れ方と「できる・できない」。コア・画面・スマホが同じ表を引く（AI の名前で if を書かない）
import { PROVIDER_IDS, PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";

/**
 * AI によってできたりできなかったりすること。前の 8 つはプロバイダーのメソッドがあること（食い違いは capability.test.ts が見張る）、
 * 後ろは実行・画面の決まり
 */
export const PROVIDER_CAPABILITIES = [
  "fork",
  "subagent_log",
  "commands",
  "models",
  "ask",
  "login",
  "sessions",
  "effort_default",
  /** 利用者がチャットで砂場なしを選べる */
  "sandbox_off",
  /** 砂場の診断（OS の拒否ログ） */
  "sandbox_diagnostics",
  /** 会話を続けたまま AI を替えられる（両方の AI に要る） */
  "switch",
  /** 一覧にないモデル名も通す */
  "any_model",
  /** ファストモード */
  "fast_mode",
  /** ultracode（向いた作業を自分からワークフローに分ける）と、ワークフローの規模 */
  "ultracode",
  /** プランの使用枠（5 時間・週）を、公式の CLI・SDK の API で 1 分ごとに読める（ステータスバーに出す。読んでも使用枠は減らない） */
  "plan_usage",
  /** 上限を超えた支払い（超過分・クレジット） */
  "pay_as_you_go",
  /** 上限を超えた支払いがクレジット（残りから引く。ない AI の支払いは、プランの追加の使用枠（超過分）） */
  "credits",
  /** 実際に動いている推論の深さを知らせる（作業ごとに記録 effort に残す。画面は届くまで深さを出さない） */
  "actual_effort",
  /** Claude Code のツール（Agent・SendMessage・run_in_background・EnterWorktree）の名前で作業の進め方を伝える（ほかの AI にはツールの名前を出さない言い方で伝える） */
  "claude_code_tools",
  /** CLI ごと Kickoff の砂場（sandbox-exec）で包む（コマンドもファイルのツールも砂場の中で動き、砂場の外へは書かせない） */
  "wrapped_sandbox",
  /** 上限に近づいた自動の圧縮の前にも圧縮前指示を挟める（圧縮の前のフック。ない AI では、手で圧縮するときだけ先に送る） */
  "auto_pre_compact",
  /** 自動圧縮の上限（トークン数）を渡せる（ない AI には設定の欄を出さず、指定を断る） */
  "auto_compact_window",
  /** 計画モードの計画を承認のカード（ExitPlanMode）で聞ける。ない AI では、計画モードの作業の終わりに計画の文書と「この計画で進める」を出す */
  "plan_approval",
  /**
   * 作業場所を移しても同じ会話を続けられる（Claude は会話を新しいセッションに写し、Codex は続きに新しい作業フォルダを渡す）。
   * ない AI（続きの会話が元の作業フォルダのまま動く Gemini など）は、移したら新しい会話にして、会話の記録を引き継ぎの文で渡す
   */
  "workplace_resume",
  /**
   * 作業場所の MCP サーバーを 1 つずつ止めて始められる（プロジェクトの信頼: まだ答えていない MCP を止めて始め、使わないにした MCP を止める）。
   * ない AI（Gemini）は 1 つだけを止められないので、まだ答えていない MCP があれば始めず、使わないにした MCP のある作業場所では使えない
   */
  "mcp_stop_each",
  /** MCP サーバーの起動の結果（つながった・失敗）を知らせる（入力欄の上の MCP のピル。ない AI は作業場所の MCP の名前だけを並べる） */
  "mcp_status",
  /** 作業の途中で MCP サーバーをつなぎ直せる（ない AI は次の作業で、もう一度つなぐ） */
  "mcp_reconnect",
] as const;
export type ProviderCapability = (typeof PROVIDER_CAPABILITIES)[number];

export interface ProviderInfo {
  /** 名前（PROVIDER_LABELS と同じ。設定の値の一覧が先に持つ） */
  label: string;
  /** チップに出す短い名前（null なら名前のまま） */
  short: string | null;
  /** ログイン・状態に使う CLI のコマンド */
  cli: string;
  /** チップの色相 */
  hue: number;
  /** アイコン（claude = Claude の印・letter = 頭文字） */
  mark: "claude" | "letter";
  /** CLI が見つからないときの文（入れ方。プロバイダーが自分の文を持つなら null） */
  installHint: string | null;
  /** 本物の実装のときにできること（対応予定の AI のときは空として扱う） */
  capabilities: readonly ProviderCapability[];
  /** つながったかを確かめる先（通信の切断で止まったあと、返事があれば再開する。その AI の API） */
  reachability: string;
  /**
   * 設定の「接続」で初めて「ブラウザでログイン」を押したときに 1 回だけ出す注意と、確かめ先の規約（null なら出さない）。
   * Gemini（Antigravity）は、規約で許された形（改変しない agy を ACP で包む）で動かすことを、知ったうえで使い始めてもらう
   */
  loginNotice: { text: string; link: { label: string; url: string } } | null;
  /**
   * AI の操作ツール（Kickoff の MCP）の答えを待つ時間の上限（ms。CLI が切る。null なら切らない）。
   * 上限のある AI には、利用者を待つツールなどが切られる前に「まだ終わっていません」と答え、結果は次の指示で伝える（earlyToolAnswerMs）
   */
  mcpToolTimeoutMs: number | null;
  /** ファストモードの説明（何と引き換えに速くなるか。できること fast_mode の AI だけ。画面の切り替えの説明と設定の欄の説明に出す） */
  fastModeNote: string | null;
}

/** つながったかを確かめる先の既定（Anthropic の API。ほかの AI は、その AI の先が決まるまでこれ） */
const ANTHROPIC_API = "https://api.anthropic.com/";

export const PROVIDERS = {
  claude: {
    label: PROVIDER_LABELS.claude,
    short: "Claude",
    cli: "claude",
    hue: 20,
    mark: "claude",
    installHint: null,
    capabilities: ["fork", "subagent_log", "commands", "models", "ask", "sessions", "effort_default", "sandbox_off", "sandbox_diagnostics", "switch", "any_model", "fast_mode", "ultracode", "plan_usage", "pay_as_you_go", "actual_effort", "claude_code_tools", "auto_pre_compact", "auto_compact_window", "plan_approval", "workplace_resume", "mcp_stop_each", "mcp_status", "mcp_reconnect"],
    reachability: ANTHROPIC_API,
    loginNotice: null,
    mcpToolTimeoutMs: null,
    fastModeNote: "応答が速くなる代わりに、Claude のプランの追加の使用枠（extra usage）から消費されます。追加の使用枠が無効な場合は通常の速度で動き、チャットに理由が表示されます。",
  },
  codex: {
    label: PROVIDER_LABELS.codex,
    short: null,
    cli: "codex",
    hue: 160,
    mark: "letter",
    installHint: "codex CLI が見つかりません（brew install codex）",
    capabilities: ["fork", "models", "ask", "login", "sandbox_off", "sandbox_diagnostics", "switch", "fast_mode", "plan_usage", "pay_as_you_go", "credits", "actual_effort", "auto_compact_window", "workplace_resume", "mcp_stop_each", "mcp_status"],
    reachability: "https://api.openai.com/",
    loginNotice: null,
    mcpToolTimeoutMs: null,
    // 速さの区分 priority（モデルの一覧の説明は「1.5x speed」〜「2x speed, increased usage」）
    fastModeNote: "応答が速くなります（モデルにより 1.5〜2 倍）。モデルによっては、ChatGPT のプランの使用枠を多く消費します。",
  },
  gemini: {
    label: PROVIDER_LABELS.gemini,
    short: "Gemini",
    cli: "agy",
    hue: 45,
    mark: "letter",
    installHint: "Antigravity CLI（agy）が見つかりません（brew install --cask antigravity-cli）",
    capabilities: ["commands", "models", "ask", "login", "sandbox_off", "switch", "plan_usage", "actual_effort", "wrapped_sandbox", "auto_compact_window"],
    // agy がサブスクで話す先（Gemini Code Assist の API。agy 1.5.24 の本体の文字列で確かめた）
    reachability: "https://cloudcode-pa.googleapis.com/",
    loginNotice: {
      text: "Kickoff は Antigravity CLI（agy）を、Google の規約で許された形（ACP）で動かします。ログインは agy 自身が受け、Kickoff はログインの情報を持ちません。",
      link: { label: "Google Antigravity の利用規約", url: "https://antigravity.google/terms" },
    },
    // agy は MCP のツールを 3 分で切る（"timed out after 3m0s"。agy 1.5.24 で確かめた）
    mcpToolTimeoutMs: 180_000,
    fastModeNote: null,
  },
  copilot: { label: PROVIDER_LABELS.copilot, short: "Copilot", cli: "copilot", hue: 280, mark: "letter", installHint: null, capabilities: ["fork", "models", "ask", "auto_compact_window"], reachability: ANTHROPIC_API, loginNotice: null, mcpToolTimeoutMs: null, fastModeNote: null },
  cursor: {
    label: PROVIDER_LABELS.cursor,
    short: null,
    cli: "agent",
    hue: 210,
    mark: "letter",
    installHint: "Cursor の CLI（agent）が見つかりません（curl https://cursor.com/install -fsS | bash）",
    capabilities: ["ask", "plan_approval"],
    reachability: ANTHROPIC_API,
    loginNotice: null,
    mcpToolTimeoutMs: null,
    fastModeNote: null,
  },
} as const satisfies Record<ProviderId, ProviderInfo>;

/** その AI の短い名前（チップ・使用枠の文。短い名前がなければ名前） */
export const providerShortName = (id: ProviderId): string => PROVIDERS[id].short ?? PROVIDER_LABELS[id];

/** その AI の表にできることがあるか（AI の ID で決まる決まり。本物の実装かは見ない。コアの状態は hasCapability） */
export const providerCan = (id: ProviderId, capability: ProviderCapability): boolean => (PROVIDERS[id].capabilities as readonly ProviderCapability[]).includes(capability);

/**
 * AI の操作ツールの答えを「まだ終わっていません」で先に返すまでの時間（ms。ツールの待ち時間に上限のある AI だけ。null なら先に返さない）。
 * CLI が切る前に答えるよう、上限の 2/3 にする（残りは答えが CLI に届くまでの余裕）
 */
export function earlyToolAnswerMs(id: ProviderId): number | null {
  const limit = PROVIDERS[id].mcpToolTimeoutMs;
  return limit === null ? null : Math.floor((limit * 2) / 3);
}

/** 会話を続けたまま替えられる AI（表で "switch" を持つもの） */
export type SwitchableProvider = { [K in ProviderId]: "switch" extends (typeof PROVIDERS)[K]["capabilities"][number] ? K : never }[ProviderId];

/** 会話を続けたまま替えられる AI の一覧（PROVIDER_IDS の順） */
export const SWITCHABLE_PROVIDERS: readonly SwitchableProvider[] = PROVIDER_IDS.filter((id): id is SwitchableProvider => providerCan(id, "switch"));
