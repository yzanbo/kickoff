/**
 * Codex の app-server（`codex app-server`。改行区切りの JSON-RPC。"jsonrpc" の欄は付けない）のやり取りのうち、Kickoff が使う分だけの型。
 * 確かめた版: codex-cli 0.177.4（`codex app-server generate-ts` の出力の v2 から手で写した。生成物はリポジトリに入れない）。
 * 版が上がって形が変わったら、生成し直して見比べ、ここを直す
 */

/** 確かめた codex-cli の版（上の型を写した版） */
export const TESTED_VERSION = "0.177.4";

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** 指示の 1 つ分（文だけを使う。画像などは添付のパスを文に書いて Read させるので使わない） */
export interface TextInput {
  type: "text";
  text: string;
  text_elements: [];
}

/** 承認を聞く決まり（Kickoff は on-request にして、守りは PreToolUse のフックで当てる） */
type AskForApproval = "untrusted" | "on-request" | "never";
/** 承認の頼みを誰に回すか（user = クライアント（Kickoff）へ。auto_review = Codex の審査のサブエージェントが決める。guardian_subagent は古い別名） */
type ApprovalsReviewer = "user" | "auto_review" | "guardian_subagent";

// 権限プロファイル（config.toml の default_permissions と [permissions.<名前>]。砂場の古い指定 sandbox_mode・sandbox_workspace_write・sandboxPolicy の代わり）。
// 古い指定と一緒には使えない（thread の sandbox・turn の sandboxPolicy と permissions を一緒に渡すと断られる）。読み込んだ config.toml（利用者・プロジェクト）に
// sandbox_mode があっても、スレッドの上書き（-c と同じ層）で選んだプロファイルが勝つ（0.173.0 で確かめた）

/** 組み込みのプロファイル（extends の親にできるのは前の 2 つだけ） */
export const BUILTIN_PERMISSIONS = { workspace: ":workspace", readOnly: ":read-only", dangerFullAccess: ":danger-full-access" } as const;
/** filesystem の特別な場所（/tmp と $TMPDIR。:workspace はどちらも書ける） */
export const SPECIAL_PATHS = { slashTmp: ":slash_tmp", tmpdir: ":tmpdir" } as const;
/**
 * ファイルの扱い。deny は読みも書きも止める（macOS は Seatbelt。Codex 自身が AGENTS.md などを読むのも砂場の補助を通すので、
 * 砂場の中から起こした app-server では thread/start が失敗する）。
 * 深い場所の指定が浅い場所の指定に勝ち、同じ場所なら deny > write > read
 */
export type FileSystemAccess = "read" | "write" | "deny";
/**
 * [permissions.<名前>] の中身。:workspace を extends しても、書ける場所の .git・.agents・.codex・.aws を読むだけにする扱いは引き継がない
 * （0.173.0。:workspace をそのまま選んだときと古い指定の workspace-write だけが付ける）
 */
export type PermissionProfileConfig = {
  extends: typeof BUILTIN_PERMISSIONS.workspace | typeof BUILTIN_PERMISSIONS.readOnly;
  network: { enabled: boolean };
  /** 場所（絶対パスか SPECIAL_PATHS）→ 扱い。キーに「.」があっても割れないよう、表ごと 1 つの値で渡す */
  filesystem: Record<string, FileSystemAccess>;
};
/** 開いたスレッドで効いているプロファイル（default_permissions か thread の permissions で選んだもの。古い指定のときは null） */
export interface ActivePermissionProfile {
  id: string;
  extends: string | null;
}

/** thread/start・thread/resume・thread/fork に共通で渡す上書き */
export interface ThreadOverrides {
  model?: string | null;
  cwd?: string | null;
  approvalPolicy?: AskForApproval | null;
  /** 承認の頼みの回し先（このスレッドとこれからのターン） */
  approvalsReviewer?: ApprovalsReviewer | null;
  /** 名前付きの権限プロファイル（このスレッドとこれからのターン） */
  permissions?: string | null;
  /** config.toml の上書き（キーは config.toml の書き方の点区切り。mcp_servers.<名前> など） */
  config?: Record<string, JsonValue> | null;
  developerInstructions?: string | null;
}

export interface ThreadStartParams extends ThreadOverrides {
  ephemeral?: boolean | null;
}
export interface ThreadResumeParams extends ThreadOverrides {
  threadId: string;
  excludeTurns?: boolean;
}
export interface ThreadForkParams extends ThreadOverrides {
  threadId: string;
  /** ここまでのターンを写す（そのターンを含む） */
  lastTurnId?: string | null;
  excludeTurns?: boolean;
}
export interface ThreadResponse {
  thread: { id: string };
  model: string;
  /** そのスレッドで使う推論の深さ（設定の値。null は深さを送らない） */
  reasoningEffort?: string | null;
  activePermissionProfile?: ActivePermissionProfile | null;
}
/** スレッドの設定が変わった知らせ（thread/settings/updated。turn/start に深さを渡すと、この作業とそれ以降の設定が変わる） */
export interface ThreadSettingsUpdatedNotification {
  threadId: string;
  threadSettings: { effort: string | null };
}

export interface TurnStartParams {
  threadId: string;
  input: TextInput[];
  clientUserMessageId?: string | null;
  cwd?: string | null;
  approvalPolicy?: AskForApproval | null;
  approvalsReviewer?: ApprovalsReviewer | null;
  /** 名前付きの権限プロファイル（このターンとこれから。sandboxPolicy とは一緒に渡せない） */
  permissions?: string | null;
  model?: string | null;
  effort?: string | null;
  /** 速さの区分（このターンとこれから。null は標準の速さに戻す） */
  serviceTier?: string | null;
}
export interface TurnSteerParams {
  threadId: string;
  input: TextInput[];
  clientUserMessageId?: string | null;
  expectedTurnId: string;
}

type TurnStatus = "completed" | "interrupted" | "failed" | "inProgress";

/** 失敗の種類（文字か、HTTP の状態を持つ形）。通信の切断・使用枠の上限の見分けに使う */
export type CodexErrorInfo = string | Record<string, { httpStatusCode?: number | null } | null>;
export interface TurnError {
  message: string;
  codexErrorInfo: CodexErrorInfo | null;
  additionalDetails: string | null;
}
export interface Turn {
  id: string;
  status: TurnStatus;
  error: TurnError | null;
}

export interface FileUpdateChange {
  path: string;
  kind: { type: "add" } | { type: "delete" } | { type: "update"; move_path: string | null };
  diff: string;
}

/** 会話の項目（使う種類だけ。ほかは type だけを見て読み飛ばす） */
export type ThreadItem = { startedAtMs?: number | null; completedAtMs?: number | null } & (
  | { type: "userMessage"; id: string }
  | { type: "agentMessage"; id: string; text: string }
  | { type: "reasoning"; id: string; summary: string[]; content: string[] }
  | { type: "commandExecution"; id: string; command: string; cwd: string; aggregatedOutput: string | null; exitCode: number | null; status: string }
  | { type: "fileChange"; id: string; changes: FileUpdateChange[]; status: string }
  | {
      type: "mcpToolCall";
      id: string;
      server: string;
      tool: string;
      arguments: JsonValue;
      status: string;
      result: { content: JsonValue[] } | null;
      error: { message: string } | null;
    }
  | { type: "webSearch"; id: string; query?: string }
  | { type: "contextCompaction"; id: string }
  /** サブエージェントの出来事（起動・やりとり・止めた・終わった）。中の作業は agentThreadId のスレッドの知らせで届く */
  | { type: "subAgentActivity"; id: string; kind: "started" | "interacted" | "interrupted" | "completed"; agentThreadId: string; agentPath: string; model: string | null; reasoningEffort: string | null }
  /** サブエージェントを動かすツール（起動・待つ・指示を足すなど）。起動（spawnAgent）なら receiverThreadIds が新しいスレッド、prompt が任せた文 */
  | { type: "collabAgentToolCall"; id: string; tool: string; status: string; senderThreadId: string; receiverThreadIds: string[]; prompt: string | null; model: string | null; reasoningEffort: string | null }
  | { type: string; id: string }
);

interface TokenUsageBreakdown {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
}
export interface ThreadTokenUsage {
  total: TokenUsageBreakdown;
  last: TokenUsageBreakdown;
  modelContextWindow: number | null;
}

/** 承認の答え（コマンド・ファイルの変更）。理由を渡す欄はないので、断った理由は turn/steer で伝える */
export type ApprovalDecision = "accept" | "acceptForSession" | "decline" | "cancel";

export interface CommandApprovalParams {
  threadId: string;
  turnId: string;
  itemId: string;
  reason?: string | null;
  command?: string | null;
  cwd?: string | null;
}
export interface FileChangeApprovalParams {
  threadId: string;
  turnId: string;
  itemId: string;
  reason?: string | null;
  grantRoot?: string | null;
}
export interface PermissionsApprovalParams {
  threadId: string;
  turnId: string;
  itemId: string;
  cwd: string;
  reason: string | null;
  permissions: { network: { enabled: boolean | null } | null; fileSystem: { read: string[] | null; write: string[] | null } | null };
}
interface UserInputQuestion {
  id: string;
  header: string;
  question: string;
  isOther: boolean;
  isSecret: boolean;
  options: { label: string; description: string }[] | null;
}
export interface UserInputParams {
  threadId: string;
  turnId: string;
  itemId: string;
  questions: UserInputQuestion[];
}
export interface ElicitationParams {
  threadId: string;
  turnId: string | null;
  serverName: string;
  mode: string;
  message: string;
}

/** 使用枠（account/rateLimits/read） */
export interface RateLimitWindow {
  usedPercent: number;
  windowDurationMins: number | null;
  resetsAt: number | null;
}
/** クレジット（上限を超えたあとに引く。残りは数の文字） */
interface CreditsSnapshot {
  hasCredits: boolean;
  unlimited: boolean;
  balance: string | null;
}
export interface RateLimitSnapshot {
  primary: RateLimitWindow | null;
  secondary: RateLimitWindow | null;
  planType: string | null;
  credits: CreditsSnapshot | null;
}
/** 表示に使うのは互換用の単一枠だけ。追加のモデル枠・枠リセット用クレジットは表示しない */
export interface RateLimitsResponse {
  rateLimits: RateLimitSnapshot;
}
/** 実行中の使用枠の知らせ（account/rateLimits/updated。分からない項目は null で、前の値を消さない） */
export interface RateLimitsUpdatedNotification {
  rateLimits: Partial<RateLimitSnapshot>;
}

/**
 * MCP サーバーの起動の様子（mcpServer/startupStatus/updated。スレッドを開くたびに、そのスレッドの MCP ごとに starting → ready / failed）。
 * 止めた MCP（enabled = false）は知らせない。作業場所の MCP は mcpServerStatus/list に出ない（信頼を上書きで渡したとき）ので、こちらで受ける
 */
export interface McpServerStatusUpdatedNotification {
  threadId: string | null;
  name: string;
  status: "starting" | "ready" | "failed" | "cancelled";
  error: string | null;
  failureReason: "reauthenticationRequired" | null;
}

/** モデルの一覧（model/list） */
export interface CodexModel {
  id: string;
  model: string;
  displayName: string;
  description: string;
  hidden: boolean;
  supportedReasoningEfforts: { reasoningEffort: string; description: string }[];
  defaultReasoningEffort: string;
  isDefault: boolean;
  /** 選べる速さの区分（ファストモードは CODEX_FAST_SERVICE_TIER） */
  serviceTiers?: { id: string; name: string; description: string }[];
}

/** ファストモードの速さの区分の ID（model/list の serviceTiers で名前が "Fast"。0.177.4 のどのモデルもこの ID） */
export const CODEX_FAST_SERVICE_TIER = "priority";
/** 標準の速さの区分の ID（null は上書きを外すだけで、config.toml の service_tier に戻りうるため、オフははっきりこれを送る。型の説明の「標準の速さは "default"」） */
export const CODEX_STANDARD_SERVICE_TIER = "default";
export interface ModelListResponse {
  data: CodexModel[];
  nextCursor: string | null;
}

/** アカウント（account/read） */
export type Account =
  | { type: "apiKey" }
  | { type: "chatgpt"; email: string | null; planType: string }
  | { type: "amazonBedrock" | "gcp" };
export interface AccountResponse {
  account: Account | null;
  requiresOpenaiAuth: boolean;
}

/** ログインを始める（account/login/start。Sign in with ChatGPT は chatgpt。Codex がブラウザの OAuth と戻り先を受け、資格情報を自分の置き場に書く） */
export type LoginStartParams = { type: "chatgpt" } | { type: "chatgptDeviceCode" };
export type LoginStartResponse =
  | { type: "chatgpt"; loginId: string; authUrl: string }
  | { type: "chatgptDeviceCode"; loginId: string; verificationUrl: string; userCode: string }
  | { type: string };
