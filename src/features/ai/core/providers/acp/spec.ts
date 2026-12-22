// ACP の CLI ごとの違い（cursor/・gemini/ が決める。宣言だけ）
import type { ApprovalContext } from "@/features/ai/core/permissionMode";
import type { TodoSnapshotItem, TodoUpdate } from "@shared/ai/turnEvents";
import type { ProviderCallbacks, ProviderTurnParams } from "@/features/ai/core/providers/types";
import type { SessionRemoval } from "@/features/ai/core/providers/sessionRemoval";
import type { ProviderId } from "@shared/settings/types";
import type { UpdatableCli } from "@shared/ai/cliUpdates";
import type { SessionResponse, ToolCall } from "./protocol";
import type { AcpPlanFile, AcpSubagentCall, AcpSubagentToolState, AcpSubagentTracker } from "./delegation";
import type { AcpUsageDeps, AcpUsageSpec } from "./usage";

/** Kickoff から始めるログイン（サブスク。acp/auth.ts） */
export interface AcpLogin {
  /** ブラウザでのログインに使う authenticate の方法（エージェント自身がブラウザを開き、ログインが終わると答える） */
  methodId: string;
  /** ログインとログインの確かめの起動の引数 */
  args: string[];
  /** ログインしていないときの案内（状態の文と、実行がログインが要ると断られたときの文） */
  notLoggedIn: string;
  /** session/new の答えから、プランの名前（読めなければ null） */
  planOf?(session: SessionResponse): string | null;
}

/** CLI 独自の知らせ（cursor/update_todos など）を受けるときの文脈 */
export interface AcpNotificationContext {
  sessionId: string | null;
  loading: boolean;
  emitTodos(update: TodoUpdate, toolCallId?: string): void;
  cb: ProviderCallbacks;
}

/** CLI ごとの違い（cursor/・gemini/ が決める） */
export interface AcpAgentSpec {
  /** AI の ID（詰まりの見張りの名前にも使う） */
  id: ProviderId;
  label: string;
  /** 起動の引数（"acp" など） */
  args(params: Pick<ProviderTurnParams, "auth">): string[];
  /** 鍵の環境変数（サブスクでは外す）と、API キーを入れる変数（なければ null） */
  keys: { keyVars: string[]; apiKeyVar: string | null };
  /** 実行のときだけ足す環境変数（ログインの確かめ・1 回だけの問い合わせには足さない） */
  turnEnv?(params: Pick<ProviderTurnParams, "autoCompactTokens" | "knownContextWindow">): Record<string, string>;
  /** authenticate で使う方法の ID（エージェントが出した一覧にあるときだけ呼ぶ。null なら呼ばない） */
  authMethod(params: Pick<ProviderTurnParams, "auth">): string | null;
  /** 動かせない理由（API キーが要るのにないなど。なければ null） */
  authProblem?(params: Pick<ProviderTurnParams, "auth">): string | null;
  /**
   * API キーのときに authenticate を必ず通す（エージェントが API キーの方法を出さなければ止める）。
   * 通さないと、エージェントが保存したアカウントのログインに黙って切り替わり、利用者が選んだのと違う支払い・枠で動くため
   */
  apiKeyAuthRequired?: boolean;
  /**
   * Kickoff から始めるログイン（サブスク）。あれば、状態はログインしているかをエージェントに聞いて見分け、実行がログインが要ると断られたら案内に読み替える。
   * 省けば Kickoff はログインに関わらない（いつもログイン済みとして扱う）
   */
  login?: AcpLogin;
  /** CLI 独自の頼み（Cursor の cursor/ask_question など）。答えなければ undefined */
  extension?(method: string, params: unknown, ctx: ApprovalContext): Promise<unknown> | undefined;
  /**
   * 「このセッションの間は許す」をエージェントに覚えさせず、Kickoff がこの実行の間覚える（エージェントには allow_once だけを返す。
   * エージェントが覚えると、以後の頼みが来なくなり Kickoff の守りが当たらないため）
   */
  allowOnceOnly?: boolean;
  /**
   * 作業中に伝えた発言を、預からずにすぐ次の指示（session/prompt）として送る（エージェントがいまの作業を end_turn で区切り、同じ会話で両方に答える）。
   * 省けば預かって、いまの指示が終わってから送る
   */
  steer?: boolean;
  /** 文脈を添えずに送るコマンドと、モデルを呼ばずに処理できる最初の CLI バージョン */
  localCommands?: ReadonlyMap<string, string>;
  /** システムプロンプトに足す文を、標準の systemPrompt の代わりに渡す CLI 独自の _meta（新しい会話と続きの両方で渡す） */
  systemPromptMeta?(text: string): Record<string, unknown>;
  /** 続ける・写す会話がもうないと答えた失敗か（session/resume・session/load・session/fork の失敗。chat は会話の記録で引き継いだ新しい会話に替える） */
  sessionMissing?(error: unknown): boolean;
  /** 会話の本体が CLI の置き場に残っているか（AgentProvider.sessionExists。env は起動の環境。省けば確かめられない CLI） */
  sessionExists?(sessionId: string, env: Record<string, string | undefined>): Promise<boolean | null>;
  /** toolCallId 自体に別会話 ID が埋め込まれている CLI で、親と同じ sessionId のツール通知・権限の頼みをサブエージェント分へ切り分ける */
  parseForeignToolCallId?(toolCallId: string): { sessionId: string; innerId: string } | null;
  /** サブエージェントを起動するツールの呼び出しか（あれば Agent の形の 1 行にし、ほかの会話から届いたツールをその下に出す。違えば null） */
  subagentOf?(call: ToolCall): AcpSubagentCall | null;
  /** サブエージェントの個体（会話 ID）と実行モデル・深さ・内部手順をローカル実行記録から補う係を作る（ACP に流れない CLI だけ） */
  createSubagentTracker?(ctx: {
    sessionId: string;
    env: Record<string, string | undefined>;
    knownModels: () => readonly string[];
    mcpServers: readonly string[];
    resumed: boolean;
    cb: Pick<ProviderCallbacks, "emit" | "subagentProgress">;
    toolState: AcpSubagentToolState;
    onLinked: (subSessionId: string, toolCallId: string) => void;
  }): AcpSubagentTracker;
  /** 計画モードで書いた計画の文書か（あれば、計画モードの作業の終わりに ExitPlanMode の形で出す。違えば null。cwd は作業フォルダ） */
  planFileOf?(call: ToolCall, cwd: string): AcpPlanFile | null;
  /** ツールの呼び出しから ToDo 一覧を拾う（違えば null） */
  todosOf?(call: ToolCall): TodoSnapshotItem[] | null;
  /** CLI 独自の知らせ（session/update 以外で答えが要らないもの）を受ける */
  notification?(method: string, params: unknown, ctx: AcpNotificationContext): void;
  /**
   * CLI に利用者が保存した、許可を聞かずに動かす規則があれば始めない理由（なければ null）。CLI が権限の頼みを出さずに動かす呼び出しは
   * Kickoff の守りを通らないため、Claude・Codex で守りが効かないときと同じく始めない。起動のたびに読む
   */
  savedRulesProblem?(): string | null;
  /**
   * 権限の頼みなしに動いた呼び出しを見張る（acp/unasked.ts）。返すのは頼みなしに書くのが CLI の決まりの場所（実体のパス。env は起動の環境）。
   * savedRulesProblem が見落とした規則で動いたら作業を止める。省けば見張らない（頼みを出さない作り方の CLI があるため）
   */
  unaskedExemptDirs?(env: Record<string, string | undefined>): string[];
  /**
   * 1 回だけ聞いた（ask）答えが、答えではなく CLI の失敗の知らせか（失敗の文を返す。答えなら null）。利用上限などを普通の答えの文で返す CLI があり、
   * そのまま使うとチャットの名前・ブランチ名などに知らせの文が入る。確かめた決まった形だけを見分ける（省けば見分けない）
   */
  askFailure?(answer: string): string | null;
}

/** CLI ごとに決めるもの（ACP の決まりのほか） */
export interface AcpProviderSpec extends AcpAgentSpec {
  /** CLI のコマンド名 */
  command: string;
  /** 入っていないときの案内 */
  installHint: string;
  /** 状態の説明（入っているとき。Kickoff から始めるログイン（login）があれば、ログインしているときの説明で、後ろに答えたプランの名前を添える） */
  statusDetail: string;
  /**
   * まるごと Kickoff の砂場（sandbox-exec）で包んで起動するときの、CLI 自身が書く置き場（実体のパス）。省けば包まない。
   * 包むのは実行に砂場の一覧（params.sandbox）があり、チャットで砂場なしを選んでいないときだけ
   */
  sandboxOwnDirs?(): string[];
  /**
   * CLI 自身の置き場の中でも、包んだ砂場で書かせない CLI の設定（実体のパス。権限の規則・フック・MCP など、書くと次の会話から Kickoff の守りを通らずに動くもの）。
   * 起動のたびに聞く。省けば止めない
   */
  sandboxOwnConfig?(): string[];
  /** 新しい版を知らせる CLI（@shared/ai/cliUpdates の名前。設定の「接続」に最新の版と上げるコマンドを出す。省けば知らせない） */
  updates?: UpdatableCli;
  /** 会話を開いた答えの設定の選択肢（model・thought_level）から、チャット欄のモデルの一覧を作る（acp/catalog.ts） */
  models?: boolean;
  /** 届いた / のコマンド（available_commands_update）を候補に出す。compact があれば手での圧縮をそのコマンドで頼む */
  commands?: boolean;
  /** プランの使用枠を読むコマンド（会話を使わない公式のコマンド。acp/usage.ts。省けば読まない） */
  usage?: AcpUsageSpec;
  /**
   * 会話を写す session/fork の写し方。whole = 丸ごと写す（時点は指せない。copySession になり、chat は会話の最後の時点からだけ使う）。
   * ACP が時点を指す分岐を出したら、時点の印を足して fork（時点まで）を持たせる。省けば写さない（chat は会話の記録で引き継ぐ）
   */
  sessionFork?: "whole";
  /** 会話を CLI の正式な方法で消す（AgentProvider.sessionRemoval。省けば消さない） */
  sessionRemoval?(deps: AcpRemovalDeps): SessionRemoval;
}

/** 会話を消すのに要るもの（AcpProvider が渡す） */
export interface AcpRemovalDeps {
  /** CLI の実行ファイル（なければ null） */
  executable(): string | null;
  /** 起動の環境（鍵を外したもの） */
  env: Record<string, string | undefined>;
  run?: AcpUsageDeps["run"];
  /** 会話の一覧の題名（会話の ID → 題名。acp/sessionList.ts） */
  titles(): Promise<Map<string, string>>;
}
