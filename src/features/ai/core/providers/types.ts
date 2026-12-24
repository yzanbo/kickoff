import type { Workplace } from "@/foundation/core/workplace/worktrees";
import type { Project } from "@shared/projects/types";
import type { ToolEndpoint } from "@/foundation/core/aiTools/host";
import type { ProviderAuth } from "./keys";
import type { SessionRemoval } from "./sessionRemoval";
import type { ProviderCliStatus, SlashCommandOption, EffortDefault, ModelOption, ProviderAskDefault } from "@shared/ai/types";
import type { ProviderUsage, SpendingNote } from "@shared/ai/usage";
import type { ApprovalKind, ApprovalReply, RememberScope } from "@shared/ai/approvals";
import type { AgentEvent, CommandOutput, SubagentInfo, ApiRetryInfo, BackgroundState, TodoUpdate } from "@shared/ai/turnEvents";
import type { WorkflowRunData } from "@shared/ai/workflowRun";
import type { McpServerStatus } from "@shared/ai/mcpStatus";
import type { EffortLevel, PermissionMode, ProviderId, WorkflowSize } from "@shared/settings/types";

/**
 * エージェント実行基盤の抽象化。
 * Claude Code（Agent SDK）を最初の実装とし、Codex / Copilot / Cursor などは同じインターフェースで追加する。
 * AI の操作ツールはコアの MCP サーバー（ProviderTurnParams.tools）で渡し、プロバイダーごとに作らない。
 */
/**
 * 1 回だけ聞くときのモデルの区分（ask。プロバイダーに依らない）: light = 軽い問い合わせ（名前・ブランチ名の案）/ standard = 文を書き直すなど質が要るもの。
 * どのモデルに当てるかはプロバイダーが決める（Claude は light = haiku・standard = sonnet）
 */
export type AskModel = "light" | "standard";

/** ツールを使わずに 1 回だけ聞くとき（ask）の指定（modelId / effort 省略時は model 区分の既定、null は AI の既定に任せる） */
export interface AskOptions {
  model?: AskModel;
  modelId?: string | null;
  effort?: EffortLevel | null;
}

export interface AgentProvider {
  readonly id: ProviderId;
  readonly label: string;
  /** false の場合は UI に「未対応」と表示し、実行を受け付けない */
  readonly implemented: boolean;
  /** CLI のインストール・ログイン状態 */
  status(): Promise<ProviderCliStatus>;
  /** 利用者のサブスクの使用枠（公式の CLI・SDK が認証する） */
  usage?(): Promise<ProviderUsage>;
  /** チャット欄で選べるモデルの一覧 */
  models?(): Promise<ModelOption[]>;
  /** チャット欄の / で出すコマンド（scope が作業場所の設定を読むとするときだけ、cwd のプロジェクトのコマンド・スキルも含む） */
  commands?(cwd: string, scope: CommandsScope): Promise<SlashCommandOption[]>;
  /** その作業場所の設定とモデル（null = 既定）で ultracode を使えるか（ワークフローを設定で切っていれば false。分からなければ null） */
  ultracodeAvailable?(cwd: string, scope: CommandsScope, model: string | null): Promise<boolean | null>;
  /** モデルを呼ばず、指示に文脈を添えずに送る CLI のコマンドか（添付のない指示だけに使う） */
  isLocalCommand?(prompt: string): boolean;
  /**
   * ツールを使わずに 1 回だけ聞いて、答えの文を返す（チャットの名前・ノートの要約と AI の整理・ブランチ名の案。チャットの記録には残さない）。
   * model: 軽い問い合わせは light（既定）、文を書き直すなど質が要るものは standard。modelId / effort が渡されたときはそちらを優先する
   */
  ask?(prompt: string, options?: AskOptions): Promise<string>;
  /** 1 プッシュの ask（軽量既定）で実際に使うモデルと推論の深さを返す（取得不能・AI 既定お任せ時は null 項目） */
  askDefault?(): Promise<ProviderAskDefault>;
  /**
   * 会話を messageId の位置までで分けた、新しいセッションを作る（ここから分岐。対応していなければ未実装）。
   * keep は写す区切り（圧縮の印から次の印まで）の数: 同じ会話を続けるもの（分岐・巻き戻し）は既定の 3、子チャットは 1。
   * stoppedMcps は写すときに起動させない作業場所の MCP（作業を始めるときの ProviderTurnParams.stoppedMcps と同じ。CLI を動かして写す AI が使う）。
   * 写す元の会話がもうなければ SessionMissingError（sessionMissing.ts）を投げる（copySession も同じ）
   */
  fork?(sessionId: string, messageId: string, cwd: string, opts?: { keep?: number; stoppedMcps?: readonly ProjectMcpRef[] }): Promise<string>;
  /**
   * 会話を丸ごと写した新しいセッションを作る（時点は指せない。fork を持たない AI が、会話の最後の時点からの分岐・子チャットに使う。
   * ほかの時点は chat が会話の記録で引き継ぐ。対応していなければ未実装）
   */
  copySession?(sessionId: string, cwd: string): Promise<string>;
  /**
   * AI の会話の本体が残っているか（null = 分からない）。CLI が「会話がない」と答えたとき、新しい会話で動かし直す前に chat が確かめる
   * （一時的に読めないだけの失敗と区別するため。失敗の文に会話の ID まで入り、それだけで決められる AI は未実装）
   */
  sessionExists?(sessionId: string, cwds: string[]): Promise<boolean | null>;
  /**
   * 会話を写す（fork・copySession）のが、会話記録のファイルを書くだけか（AI の CLI を動かさない）。
   * 省けば、写すのに作業場所で AI の CLI を動かす扱い（作業を始めるのと同じく作業場所の設定を読み、MCP サーバーなどを起動しうるので、
   * chat はプロジェクトの信頼の門を通るときだけ写す）
   */
  readonly copiesFilesOnly?: boolean;
  /** 会話記録のファイル（Claude Code だけ。持たないプロバイダーは未実装） */
  readonly sessions?: SessionStore;
  /** 会話を AI の正式な方法で消す（会話記録をファイルのままゴミ箱へ移せない AI。外すと、その AI の会話の片付けが止まる） */
  readonly sessionRemoval?: SessionRemoval;
  /**
   * サブエージェントの会話（依頼・発言・ツールと結果）を、記録から読む（「サブエージェントに子チャットで聞く」で添える。読めなければ空）。
   * sessionId はサブエージェントを動かした親のセッション、cwd はそのセッションを動かした作業フォルダ
   */
  subagentLog?(sessionId: string, agentId: string, cwd: string): Promise<SubagentLogItem[]>;
  /**
   * ブラウザでログインを始める（CLI が自分でログインの戻り先を受け、資格情報を CLI の置き場に書く。Kickoff は資格情報を持たない）。
   * 開く URL（CLI が自分でブラウザを開くなら null）と、終わりを待つ Promise・やめる関数を返す。ブラウザでのログインを持たないプロバイダーは未実装
   */
  login?(): Promise<ProviderLogin>;
  /** 推論の深さを指定しないとき（既定）に CLI が使う深さを設定から求める（読むだけ。対応していなければ未実装） */
  effortDefault?(model: string | null, cwd: string): Promise<EffortDefault>;
  /** CLI の決まりでいつも書ける場所（Claude Code の計画とメモリ。持たない AI は省く。書き込み先の守りが聞かずに通す） */
  readonly writeExceptions?: WriteExceptions;
  /** 1 ターン分（ユーザーの 1 メッセージに対する応答完了まで）を実行する */
  run(params: ProviderTurnParams, callbacks: ProviderCallbacks, signal: AbortSignal): Promise<ProviderTurnResult>;
}

/** 始めたブラウザでのログイン（login の答え） */
export interface ProviderLogin {
  /** 利用者のブラウザで開く URL（null なら CLI が自分でブラウザを開く。Gemini の agy） */
  authUrl: string | null;
  /** ログインの終わり（成功なら true。失敗・やめたら理由で reject） */
  completed: Promise<true>;
  /** やめる */
  cancel(): void;
}

/** サブエージェントの会話の 1 つ分（プロバイダーによらない形。user は依頼と、あとから伝えた指示） */
export type SubagentLogItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "tool"; name: string; input: unknown; result: string | null; isError: boolean };

/** 自動の圧縮の前に足す圧縮前指示（ProviderTurnParams.preCompact。文はどれも chat が作る） */
export interface PreCompactRequest {
  message: string;
  contextWindow: number | null;
  contextTokens: number | null;
  nudge: string;
  doneMark: string;
}

/** 指示に添えた画像（実体のパスと MIME） */
export interface TurnImage {
  path: string;
  mimeType: string;
}

export interface ProviderTurnParams {
  cwd: string;
  prompt: string;
  /** 指示の ID（自分の発言の記録の message_uuid。Claude Code は会話の中の発言の ID に使う） */
  promptId?: string;
  /**
   * 指示に添えた画像（パスは prompt にも書き添えてある）。画像を指示と一緒に受け取れる AI だけが中身を渡し、ほかの AI は書き添えたパスを
   * ファイルを読むツールで読む。省けばなし
   */
  images?: TurnImage[];
  /** 手で頼んだ圧縮（prompt は "/compact"。Claude Code はその文で、ほかの CLI はこの印で圧縮の関数を呼ぶ） */
  compact: boolean;
  /** プロバイダー既定のシステムプロンプトに追記する Kickoff の文脈 */
  systemPrompt: string;
  /** 続きの会話の場合、前回のセッション ID */
  resumeSessionId: string | null;
  model: string | null;
  /** 推論の深さ（null なら指定しない＝SDK とモデルの既定） */
  effort: EffortLevel | null;
  /** 権限モード（ファイルの編集を自動で承認するかも、これで決まる） */
  permissionMode: PermissionMode;
  /** ファストモード（対応していないモデル・プランでは通常の速度になる） */
  fastMode: boolean;
  /** ultracode（null なら効かせない）。size: ワークフローの規模（null なら指定しない）・support: モデルが対応しているか（効かなかったときの知らせの文を分ける） */
  ultracode: { size: WorkflowSize | null; support: "supported" | "unknown" } | null;
  /** 自動圧縮の上限（トークン数。null なら指定しない = その AI・モデルの既定）。モデルの上限より大きい値も来るので、渡すときに収める */
  autoCompactTokens: number | null;
  /** 前の作業で分かったコンテキストの上限（まだ分からない・モデルを替えた直後なら null） */
  knownContextWindow: number | null;
  /**
   * 上限に近づいて自動で圧縮する前に足す圧縮前指示（null なら足さない）。message: AI に送る文（前置き付き）・
   * contextWindow: コンテキストウィンドウ（前の作業で分かったもの。分からなければ null = プロバイダーが作業の初めに読んだ枠で見る）・contextTokens: いまのコンテキストの大きさ（前の作業の終わりの値。分からなければ null）・
   * nudge: 合図のあと裏の作業を待って止まったときに足す発言・doneMark: 済んだ合図の一文
   */
  preCompact?: PreCompactRequest | null;
  /**
   * 指示に添える文脈（このチャットの名前と親チャットなど。null・省略なら添えない）。Claude Code は続きのセッションでは
   * システムプロンプトを取り直さず（記録の prompt_snapshot を使い回す。分岐した子チャットは親のもの）、送るたびに変わる文脈が届かないため、
   * 実行の初めの指示にだけ添える
   */
  turnContext?: string | null;
  /** 作業フォルダ以外に読み取りを許すフォルダ（添付ファイルの保存先・参照資料など） */
  additionalDirectories: string[];
  /**
   * 作業場所の設定の MCP サーバーのうち、この実行では起動させないもの（プロジェクトの信頼で、まだ答えていない・使わないにしたもの。省略・空なら止めない）。
   * MCP を 1 つずつ止められる AI（mcp_stop_each）だけが受け取り、それぞれの CLI の書き方で止める
   */
  stoppedMcps?: ProjectMcpRef[];
  /** 子プロセスに足す環境変数（プロジェクトで選んだ GitHub のアカウントのトークン GH_TOKEN。省略なら足さない） */
  env?: Record<string, string>;
  /**
   * この実行の AI の操作ツールの接続先（コアの MCP サーバー。aiTools/host.ts）。turn.ts が機能の組からレジストリで作って登録し、
   * プロバイダーはそれぞれの CLI の書き方で MCP サーバーとして渡すだけ（中身を自分で作らない・知らない）。省略・空なら渡さない
   */
  tools?: ToolEndpoint[];
  /** ログインの仕方（api_key ならそのキー。省略ならサブスク = 各 CLI のログイン。キーを AI の Bash から読めない渡し方にするのはプロバイダー） */
  auth?: ProviderAuth;
  /** 自分で起動した CLI の PID。診断のチャットの境界に使う */
  onAgentSpawned?: (pid: number) => void;
  /**
   * AI の Bash の砂場（guard の bashSandbox.ts。Bash が書ける場所を作業場所・ノートのフォルダ・決まりの例外だけにし、
   * 止めるのは OS）。プロバイダーが自分の砂場の設定に直す。null ならかけない
   */
  sandbox: SandboxPlan | null;
  /** 利用者がこのチャットで明示的に砂場なしを選んだ */
  sandboxOff: boolean;
  /**
   * 守りの門（chat が実行ごとに作る。断る・聞く・権限モードの答えはここから。承認を聞いてくる CLI（Codex・Copilot・ACP）は、
   * 聞かれたコマンド・書く先・読む先をこれに当てる）。承認なしで流してよいコマンドの一覧も持つ
   */
  gate: ToolGate;
}

/** 門の答え: 通す（forSession: このセッションの間は覚える / approved: 守りの書き込み先のカードで利用者が許した）/ 断る（AI に伝える理由） */
export type GateOutcome = { allow: true; forSession?: boolean; approved?: boolean } | { allow: false; reason: string };

/** 門が見る呼び出し（Claude Code のツールの名前と入力の形） */
export interface GateCall {
  name: string;
  input: Record<string, unknown>;
}

/** 承認カードに添える呼び出し情報と、待つのをやめる合図（省けば実行の signal） */
export interface GateAsk {
  toolUseId?: string;
  agentId?: string;
  title?: string;
  description?: string | null;
  signal?: AbortSignal;
}

/** 守りの門（guard の gate.ts が作る。テスト・守りのない実行は permissionMode.ts の permissionOnlyGate） */
export interface ToolGate {
  /** 守りを当てる: 断る守り → 断る / 聞く守り → 権限モードによらず承認カード / どれも言わなければ null（権限モードに任せる） */
  guard(call: GateCall, ask?: GateAsk): Promise<GateOutcome | null>;
  /** 断る守りだけを当てる（聞く守りは見ない。断らなければ null） */
  deny(call: GateCall): Promise<Extract<GateOutcome, { allow: false }> | null>;
  /** 書く先を 1 つずつ guard（Write）に当てる: 最初に断られた答え・聞いて許されたものがあれば通す・どれも言わなければ null */
  guardWrites(paths: string[], ask?: GateAsk): Promise<GateOutcome | null>;
  /** 読む先を guard（Read）に当てる */
  guardRead(path: string, ask?: GateAsk): Promise<GateOutcome | null>;
  /** 守りが何も言わなかったときの、権限モードによる答え（command = コマンド / edit = ファイルの変更） */
  byMode(kind: "command" | "edit", call: GateCall, ask?: GateAsk): Promise<GateOutcome>;
  /** 「このチャットでは許可」で覚えた書く先への書き込みか（Claude Code は聞き直さずに通す。守りが何も言わなかったときに見る） */
  remembered(call: GateCall): boolean;
  /** 承認なしで流してよいコマンドの頭（Claude Code の許可ルールに写す） */
  readonly allowedCommands: readonly string[];
  /** AI に見せないノートの場所（字面と実体の絶対パス。Claude Code の権限の deny に写す。砂場を切ったチャットでも渡す。なければ空） */
  readonly hiddenDirs: readonly string[];
  /** 砂場で止まった Bash の出力（失敗で終わったコマンド）に添える文（断られた場所・なぜ・代わりの道。砂場がない・読み取れなければ null） */
  sandboxDeniedNote(output: string): Promise<string | null>;
  /** 断ったことを AI に伝える文 */
  note(what: string, reason: string): string;
}

/** Bash の砂場（パスはどれも実体のパス。guard の bashSandboxFor が作り、プロバイダーが自分の砂場の設定に直す） */
export interface SandboxPlan {
  /** 書けるフォルダ（作業場所・ノートのフォルダ・決まりの例外） */
  writableDirs: string[];
  /** 書かせないもの（読めるフォルダに足した添付の保存先・作業場所の外の参照資料。プロバイダーが読めるフォルダを書けるようにしてしまうため。共通のチャットでは利用者のプロジェクトも。書けるフォルダの中にあっても書かせない） */
  readOnlyDirs: string[];
  /** 砂場の外で流すコマンド（Claude Code の許可ルールの書き方 `<コマンド>:*`。中で自分の砂場をかけるので砂場の中では動かないもの） */
  unsandboxedCommands: string[];
  /** Bash の通信を通す中継のポート（どこへでも通す。ネットワークは絞らない。なければ null = プロバイダーの中継のまま） */
  proxyPort: number | null;
  /**
   * 一時フォルダの代わりにコマンドの一時ファイルを置くフォルダ（作業場所の中。作ってある）。readOnlyDirs のどれかが一時フォルダの中にあるときだけ（共通のチャットで、
   * 一時フォルダに置いた利用者のプロジェクト）。Codex は一時フォルダを書ける場所から外してこちらを使わせる。
   * 省略・null = 一時フォルダをそのまま書ける
   */
  commandTempDir?: string | null;
  /** 読ませない場所（AI に見せないノート。実体のパス）。読みを止める設定のある砂場（Claude Code の denyRead・Codex の権限プロファイルの deny・包んだ砂場）が使う。省略 = なし */
  deniedReadDirs?: string[];
  /** Kickoff の保存先の読み書きを止める決まり（guard の storeGuardOf が作る。3 つの砂場が同じものを使う）。省略・null = 止めない */
  store?: StoreGuard | null;
}

/**
 * Kickoff の保存先（DB・token・控えの置き場など）の読み書きを止める決まり（パスはどれも実体のパス）。
 * 砂場は保存先を読みも書きも止めてから、中の例外だけを戻し、最後に deniedReadDirs（見せないノート）を止め直す
 */
export interface StoreGuard {
  /** 保存先 */
  dir: string;
  /** 中で読むだけ許す場所（添付・kickoff-trash の置き場・保存先の中の読むだけのフォルダ） */
  readable: string[];
  /** 中で読み書きを許す場所（ゴミ箱・保存先の中の書けるフォルダ。書けるフォルダは writableDirs にも入っている） */
  writable: string[];
  /**
   * 書かせない項目（保存先の中の、writable でもその祖先でもないファイル・フォルダ。祖先は中へたどる）。書ける場所が保存先を含み、writable があるときだけ作る
   * （書かせない側の中を書ける側に戻す設定のない砂場（Claude Code）が、保存先を丸ごと書かせない側に入れられないため）。省略 = 作っていない
   */
  unwritable?: string[];
}

/** CLI の決まりでいつも書ける場所（実体のパス。Claude Code の計画）。書き込み先の守りが聞かずに通す */
export interface WriteExceptions {
  /** いつも書けるフォルダ（Claude Code の計画 ~/.claude/plans） */
  writableDirs: string[];
}

/** 書き込み先の守りに chat が渡すもの（guard の writeScope.ts が、その AI の決まりの例外を足して判定の様子にする） */
export interface WriteScopeParams {
  /** チャット自身の書ける場所（ノートのフォルダ。実体のパス）。断るフォルダの中にあっても書ける */
  writableDirs: string[];
  /** 決まりの例外で書けるフォルダ（OS の一時フォルダ。実体のパス）。断るフォルダの中は書けない（なければ空） */
  exceptionDirs?: string[];
  /** プロジェクトの本体とワークツリー */
  workplaces(): Promise<Workplace[]>;
  /** 承認カードの「このチャットでは許可」で許したファイル（実体のパス。チャットごとに作業をまたいで持つ。保存しない） */
  allowed: Set<string>;
  /** 聞かずに断るフォルダと、断るとき AI に返す文（共通のチャットから見た利用者のプロジェクトのフォルダ・ノートのフォルダ。なければ断るフォルダはない） */
  denied?: { dirs: string[]; reason: string } | null;
}

/** 門を作る材料（chat が実行ごとに集める。プロバイダーには渡さず、門だけを渡す。上の機能の守り = 見せない DB・Docker はプロジェクトと作業フォルダから自分で引く） */
export interface GuardMaterials {
  cwd: string;
  permissionMode: PermissionMode;
  /** チャットのプロジェクト（見せない DB の接続・Docker の作業場所を引く） */
  project: Project;
  /** 読むだけで書き込ませないパス（リポジトリの外の参照資料） */
  readOnlyPaths?: string[];
  /** Git で管理していないファイルだけを書けるチャットか（ワークツリーの実行環境の［AI で整える］。guard の scope.ts の untrackedRule で断る） */
  untrackedOnly?: boolean;
  /**
   * AI の書き込み先の守り（guard の writeScope.ts。ファイルを書き換えるツールの先を、作業場所・ノートのフォルダ・決まりの例外だけにする。
   * 同じリポジトリのほかの作業場所は断り、それ以外の外は承認カードで聞く）。なければ付けない（Git で管理していないファイルだけを書けるチャットは、そちらの守りが絞る）
   */
  writeScope?: WriteScopeParams | null;
  /** ファイルを消す Bash（rm・find -delete・git clean など）を断り、kickoff-trash を使わせる守り（guard の deleteGuard.ts）を付けるか */
  deleteGuard?: boolean;
  /** Bash の砂場（砂場で止まったときの文に使う。なければ文を添えない） */
  sandbox?: SandboxPlan | null;
  /** その AI の CLI の決まりでいつも書ける場所（AgentProvider.writeExceptions。書き込み先の守りに足す） */
  writeExceptions?: WriteExceptions;
  /** AI に読ませない場所（AI に見せないノート。guard の aiHiddenGuard.ts が、権限モードによらず中への操作を断る） */
  hiddenDirs?: string[];
}

/** 実行ごとに門を作る関数（guard が出し、chat が実行の材料と承認の関数を渡して作る） */
export type ToolGateFactory = (materials: GuardMaterials, cb: Pick<ProviderCallbacks, "requestApproval">, signal: AbortSignal) => ToolGate;

export interface ApprovalRequest {
  kind: ApprovalKind;
  toolName: string;
  input: Record<string, unknown>;
  title?: string;
  description?: string;
  canRemember: boolean;
  /** 「覚える」の範囲（省いたら rule = 許可のルールに足す） */
  rememberScope?: RememberScope;
  /** 承認を求めているツールの呼び出し ID（Claude Code の toolUseID） */
  toolUseId?: string;
  /** サブエージェントの中で動いているときの、そのサブエージェントの ID（Claude Code の agentID。メインエージェントなら undefined） */
  agentId?: string;
}

/** 作業場所の設定の MCP サーバー（どの設定ファイルの、どの名前か。file は作業場所からの相対パス） */
export interface ProjectMcpRef {
  file: string;
  name: string;
}

/**
 * / のコマンドを聞くときの作業場所の扱い（プロジェクトの信頼が実行の門と同じ決まりで決める）。
 * workplace: false は始めさせないプロジェクト（信頼していない・まだ聞いていない）で、作業場所の設定を読まない（AI の CLI が起動のときにリポジトリのフック・MCP サーバーを動かしうるため）。
 * stoppedMcps は読むときに止める作業場所の MCP（ProviderTurnParams.stoppedMcps と同じ）
 */
export interface CommandsScope {
  workplace: boolean;
  stoppedMcps: ProjectMcpRef[];
}

/** 作業中のチャットへの操作（ストリーミング入力が開いている間だけ） */
export interface TurnControl {
  /** 作業を止めずに発言を足す（いまの手順の切れ目でメインエージェントが読む）。入力が閉じていれば false */
  tell(text: string, uuid?: string): boolean;
  /** 裏で動いている作業を 1 つ止める（サブエージェント・コマンド） */
  stopTask(taskId: string): Promise<void>;
  /**
   * 止めて始めた作業場所の MCP サーバー（ProviderTurnParams.stoppedMcps）を、作業の途中で起動する（利用者が使うに変えたとき。つながるのは待たない）。
   * 途中で起動できない AI は持たない（次の作業から起動する）
   */
  startMcps?(mcps: ProjectMcpRef[]): void;
  /** MCP サーバーをつなぎ直す（名前は mcpStatus で知らせたもの。結果も mcpStatus で）。作業の途中でつなぎ直せない AI は持たない（次の作業で、もう一度つなぐ） */
  reconnectMcp?(name: string): void;
}

export interface ProviderCallbacks {
  emit(event: AgentEvent): void;
  /** 返答の文字を生成されたそばから渡す（画面のストリーミング表示用。保存しない） */
  stream?(text: string): void;
  /** サブエージェントの途中経過（保存しない） */
  subagentProgress?(info: SubagentInfo): void;
  /** 実行中のコマンドの出力の終わりの部分（増えたときだけ。保存しない） */
  commandOutput?(output: CommandOutput): void;
  requestApproval(request: ApprovalRequest, signal: AbortSignal): Promise<ApprovalReply>;
  /** AI の API への通信を再試行しているところ（通信が切れたときなど）。返答が届き始めたら null（保存しない） */
  retry?(info: ApiRetryInfo | null): void;
  /** 裏で動いている作業・メインの返答が終わったかが変わったとき（保存しない） */
  background?(state: BackgroundState): void;
  /** ワークフロー 1 回の様子（変わりうるたびに丸ごと。間引くのと保存はコアが） */
  workflow?(run: WorkflowRunData): void;
  /** 上限を超えたあとの支払いの様子を AI が知らせた（Claude は超過分で動いているか、Codex はクレジット。引かれ始めたかは使用状況の見張りが決める） */
  spending?(note: SpendingNote): void;
  /** 会話を圧縮（要約）し始めた・終わった（手で圧縮したときも、上限に近づいて自動で圧縮されたときも。保存しない）。
   * 成功したら、要約の記録（emit の compact）を出してから終わりを知らせる（終わりで預かった「いま」を伝えるので、逆だと圧縮後指示より先に伝わる） */
  compacting?(active: boolean): void;
  /** 図のツール（show_visual・update_visual）の中身を書いている途中か（書き始めた・書き終えた。保存しない） */
  toolInputStreaming?(toolName: string, active: boolean): void;
  /**
   * 会話の圧縮に失敗した（理由。分からなければ null）。知らせるかはコアが決める（手で圧縮したときだけお知らせに残す。
   * 自動の圧縮の失敗は、要約するものがない（too_few_groups）なども含むので Claude Code も知らせない）
   */
  compactFailed?(reason: string | null): void;
  /**
   * 作業の途中でコンテキストの大きさが変わった（圧縮の直後。要約したあとの大きさが分からなければ、次のメインの応答のトークン数）。
   * 作業の終わりを待たずに画面のメーターへ反映するため（保存はコアが）
   */
  context?(tokens: number): void;
  /**
   * 自動圧縮の枠・始まる位置（トークン数。位置が分からなければ null）と、AI の側で有効かを読んだ（作業の初めと、圧縮したあと。読める AI だけ）。
   * 止めた作業でも残すよう、結果ではなく知らせで渡す（保存はコアが）
   */
  autoCompactMeasured?(measure: { window: number; threshold: number | null; enabled: boolean }): void;
  /** 作業中のチャットへの操作を渡す（終わったら null） */
  control?(control: TurnControl | null): void;
  /** MCP サーバーの様子（つながったか）が変わった（丸ごと。Kickoff の道具 = ProviderTurnParams.tools と、止めたものは入れない。保存しない） */
  mcpStatus?(servers: McpServerStatus[]): void;
  /** 自動の圧縮の前に、圧縮前指示（ProviderTurnParams.preCompact）を足した（uuid: 足した発言の ID。記録はコアが残す） */
  preCompactSent?(uuid: string): void;
  /** 圧縮前指示の合図のあと、裏の作業の終わりだけを待って止まったので、圧縮を走らせる発言（preCompact.nudge）を足した（記録はコアが残す） */
  preCompactNudged?(uuid: string): void;
  /** AI が知らせた ToDo 一覧（Claude Code 以外の AI。コアが重ね・重複排除して todo_snapshot として記録に残す） */
  todos?(update: TodoUpdate): void;
}

export interface ProviderTurnResult {
  status: "completed" | "failed" | "cancelled";
  sessionId: string | null;
  result?: string;
  error?: string;
  /** API 換算の推定コスト（サブスクリプション利用時も参考値として記録） */
  costUsd?: number;
  turns?: number;
  /** 最後の応答の時点で、コンテキストウィンドウに入っているトークン数とその上限 */
  context?: { tokens: number; window: number | null };
  /** メインの会話の最後のメッセージの ID（ここから分岐するときの位置） */
  lastMessageId?: string;
  /** 失敗が通信の切断によるものか（つながったら自動で再開する） */
  network?: boolean;
  /** 再開の要求が「指定セッションは存在しない」と返し、指示を送る前に失敗したときだけ true。 */
  resumeSessionMissing?: true;
  /** 使用枠の上限で止まった（resetsAt: 枠が戻る時刻。Claude Code が知らせたときだけ） */
  usageLimit?: { resetsAt: string | null };
}

/** 子チャットが親の会話を写すときに残す区切りの数（最新の要約とそのあとのやり取りだけ） */
export const CHILD_FORK_KEEP = 1;

/** 会話記録のファイルの API（AgentProvider.sessions。どれも、記録を持たない・写せないプロバイダーは未実装） */
export interface SessionStore {
  /** チャットを消したとき、そのセッションの記録を trash で移す（cwds は動かした作業フォルダの候補。移した数を返す） */
  discard?(sessionIds: string[], cwds: string[], trash: (path: string) => Promise<void>): Promise<number>;
  /**
   * 長く続けたセッションを、終わりの直近の区切り（既定 3）だけにした新しいセッションにする（元のセッションは変えない）。
   * 発言の ID はそのまま。新しいセッションの ID と、元の記録のファイル（呼ぶ側がゴミ箱へ入れる）を返す。切るものがない・見つからなければ null
   */
  trim?(sessionId: string, cwd: string): Promise<{ sessionId: string; previousFile: string } | null>;
  /**
   * 作業場所を移すとき、会話を新しいセッションに写す（直近の区切り、足りなければ丸ごと。発言の ID は保つ。ファイルの控えは写さない。
   * 元のセッションは変えない）。新しいセッションの ID と、元の記録のファイルを返す。元の記録が見つからなければ null（写せなければそのセッションのまま移す）
   */
  copyForMove?(sessionId: string, cwd: string): Promise<{ sessionId: string; previousFile: string } | null>;
  /** 会話のフォルダにあるワークフローのスクリプトの場所（script は会話のフォルダからの相対パス。フォルダの外を指す・見つからなければ null） */
  workflowScript?(sessionId: string, cwd: string, script: string): Promise<string | null>;
  /** セッションの記録のファイルの様子（cwds は動かした作業フォルダの候補。なければ null。Kickoff が作ったセッションの片付け） */
  info?(sessionId: string, cwds: string[]): Promise<SessionFileInfo | null>;
  /** 作業フォルダ cwd で動かしたセッションの記録を置く場所（あるかは見ない。DB を控えに戻したあと、ゴミ箱へ入れた記録を元へ戻す） */
  fileOf?(sessionId: string, cwd: string): string;
  /** すべての会話記録のファイル（どのチャットも使っていない記録の一覧。新しい順） */
  list?(): Promise<SessionFileInfo[]>;
}

/** 会話記録のファイルの様子（Kickoff が作ったセッションの片付け・どのチャットも使っていない記録の一覧） */
export interface SessionFileInfo {
  sessionId: string;
  file: string;
  size: number;
  modifiedAt: string;
  /** 動かした作業フォルダ（記録の頭の cwd。なければ null） */
  cwd: string | null;
  /** 最初の自分の発言（頭の 200 文字。なければ null） */
  firstPrompt: string | null;
}
