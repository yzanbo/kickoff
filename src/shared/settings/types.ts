// プロバイダー・推論の深さ・権限モードなど、設定の項目の値の一覧（設定の項目と既定は各機能の src/shared/<機能>/settings.ts。束ねは src/app/shared/settings.ts）

// 並びは Kickoff の中の AI の並び全部（設定・AI を選ぶところ・使用状況）に使う。使える AI を先に、使われる見込みの多い順
export const PROVIDER_IDS = ["claude", "codex", "gemini", "copilot", "cursor"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
/** Claude Code のほかの AI（既定の選択を Claude Code と分けて持つ） */
export type OtherProviderId = Exclude<ProviderId, "claude">;
export const OTHER_PROVIDER_IDS = PROVIDER_IDS.filter((id): id is OtherProviderId => id !== "claude");

/** AI のログインの仕方: subscription = 定額のプラン（各 CLI のログイン・Codex は Sign in with ChatGPT）/ api_key = API キー（使った分の支払い） */
export const PROVIDER_AUTH_MODES = ["subscription", "api_key"] as const;
export type ProviderAuthMode = (typeof PROVIDER_AUTH_MODES)[number];
export const PROVIDER_AUTH_MODE_LABELS: Record<ProviderAuthMode, string> = { subscription: "サブスク", api_key: "API キー" };

/** AI の名前（画面・承認カード・AI に返す文） */
export const PROVIDER_LABELS: Record<ProviderId, string> = {
  claude: "Claude Code",
  codex: "Codex",
  gemini: "Gemini（Antigravity）",
  copilot: "GitHub Copilot",
  cursor: "Cursor",
};

/**
 * 推論の深さ（浅い順。AI が出す値の名前のまま）。ultra（深く考え、自分から作業をサブエージェントに任せる）と persistent（長い作業を続ける）は Codex の一部のモデルだけ。
 * モデルが持たない深さは、持つ中でいちばん深いものに寄せる（effortWithin）
 */
export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

export const EFFORT_LABELS: Record<EffortLevel, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
  ultra: "Ultra",
  persistent: "Persistent",
};

/** 権限モード（Claude Code の permissionMode と同じ意味。ファイルの編集を自動で承認するかもこれだけで決まる） */
export const PERMISSION_MODES = ["default", "acceptEdits", "auto", "plan"] as const;
export type PermissionMode = (typeof PERMISSION_MODES)[number];

export const PERMISSION_LABELS: Record<PermissionMode, string> = {
  default: "毎回確認",
  acceptEdits: "編集を自動承認",
  auto: "Auto mode",
  plan: "計画のみ",
};

/**
 * AI が Kickoff に書くツールの扱い（設定 ai_create_chat・ai_write_other_projects で同じ値）: ask = 毎回聞く / allow = 聞かずに書く / off = 書かせない。
 * 文言は設定ごとに AI_CREATE_CHAT_MODE_LABELS・AI_WRITE_OTHER_PROJECTS_MODE_LABELS
 */
export const AI_WRITE_MODES = ["ask", "allow", "off"] as const;
export type AiWriteMode = (typeof AI_WRITE_MODES)[number];

/** チャットの AI がチャット（子・兄弟・親のないチャット）を作るツール（kickoff_chat の create_chat）の扱い（作らせないならツールを渡さない） */
export const AI_CREATE_CHAT_MODE_LABELS: Record<AiWriteMode, string> = {
  ask: "毎回聞く",
  allow: "聞かずに作る",
  off: "作らせない",
};

/** 共通のチャットの AI がほかのプロジェクトに書くとき（チャットを作って頼む・チャットの名前 / 固定 / グループを変える・ノートを書く / 移す・自分を移す）の扱い */
export const AI_WRITE_OTHER_PROJECTS_MODE_LABELS: Record<AiWriteMode, string> = {
  ask: "毎回聞く",
  allow: "聞かずに書く",
  off: "書かせない",
};

/** Kickoff の中のリンクを開く場所: kickoff = Kickoff のブラウザのタブ / browser = 外部のブラウザ（設定の external_browser）。⌘ を押しながらだと反対の方で開く */
export const LINK_OPEN_TARGETS = ["kickoff", "browser"] as const;
export type LinkOpenTarget = (typeof LINK_OPEN_TARGETS)[number];
export const LINK_OPEN_TARGET_LABELS: Record<LinkOpenTarget, string> = { kickoff: "Kickoff のブラウザ", browser: "外部のブラウザ" };

/** 「今後確認しない」にできるドメインの数の上限（設定の一覧が長くなりすぎないように） */
export const TRUSTED_LINK_DOMAINS_MAX = 500;

/** ワークフローの規模（小さい順。Claude Code の設定 workflowSizeGuideline の値の名前のまま） */
export const WORKFLOW_SIZES = ["small", "medium", "large", "unrestricted"] as const;
export type WorkflowSize = (typeof WORKFLOW_SIZES)[number];
export const WORKFLOW_SIZE_LABELS: Record<WorkflowSize, string> = { small: "小", medium: "中", large: "大", unrestricted: "目安なし" };

/** 規模の一覧にある値か（保存した値・外から来た値の確かめ） */
export const isWorkflowSize = (value: unknown): value is WorkflowSize => (WORKFLOW_SIZES as readonly unknown[]).includes(value);

/** チャットだけが持ち、アプリとプロジェクトの既定には置かない選択（使用枠を多く使うので、新しいチャットはいつもオフから始める） */
export interface ChatOnlyOptions {
  /** ultracode（Claude が、向いた作業を自分からワークフロー = 多数のサブエージェントに分ける） */
  ultracode: boolean;
  /** ワークフローの規模の目安（null なら指定しない = Claude Code の設定に従う） */
  workflow_size: WorkflowSize | null;
}

/** 新しいチャット・AI を替えたチャットの、チャットだけが持つ選択の初め */
export const CHAT_ONLY_INITIAL: ChatOnlyOptions = { ultracode: false, workflow_size: null };

/** 作業ごとに選び直す選択（続きを送る・送信待ち・巻き戻しに添える） */
export interface RunOptions extends ChatOnlyOptions {
  /** モデル（null ならプロバイダーの既定） */
  model: string | null;
  /** 推論の深さ（null なら指定しない＝モデルの既定） */
  effort: EffortLevel | null;
  permission_mode: PermissionMode;
  fast_mode: boolean;
}

/** チャットが持つ選択のすべて */
export interface ChatOptions extends RunOptions {
  /** 自動圧縮の上限（トークン数。null ならその AI・モデルの既定）。送る指示には添えない（送信待ちに残った古い値で巻き戻さないため） */
  auto_compact_tokens: number | null;
}

/** 送る指示に添える選択の一部。書いていない項目は、チャットのいまの選択のまま */
export type RunOptionsPatch = Partial<RunOptions>;
/** チャットを作るときに指定する選択の一部。書いていない項目は、優先の順（作るとき → プロジェクト → アプリ）で次のものに従う */
export type ChatOptionsPatch = Partial<ChatOptions>;
/** 既定に置ける選択（アプリの既定） */
export type ChatDefaults = Omit<ChatOptions, keyof ChatOnlyOptions>;
/** プロジェクトの既定（書いていない項目はアプリの既定に従う） */
export type ChatDefaultsPatch = Partial<ChatDefaults>;

/** Claude Code のほかの AI の既定の初め（モデル・推論の深さはその AI の既定に任せ、権限モードは毎回確認） */
export const PROVIDER_BASE_CHAT_OPTIONS: ChatDefaults = { model: null, effort: null, permission_mode: "default", fast_mode: false, auto_compact_tokens: null };
