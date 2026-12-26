// チャットの機能が受け取るもの（ChatDeps・ChatEnv）と、ほかの機能に出す API（ChatApi）の形。実装は index.ts の createChat
import type { McpToolHost } from "@/foundation/core/aiTools/host";
import type { AiToolGroup } from "@/foundation/core/aiTools/tool";
import type { RecoveredReason } from "@/foundation/core/host/protocol";
import type { Param } from "@/foundation/core/http/implement";
import type { AiApi } from "@/features/ai/core/index";
import type { GroupsApi } from "@/features/groups/core/index";
import type { PaletteApi } from "@/features/palette/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import type { DatabaseStats } from "@shared/chat/databaseStats";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { ApprovalCenter } from "./approvals";
import type { MoveBases } from "./moveBases";
import type { StartNewChat } from "./newChat";
import type { NoteChatLink } from "./notesLink";
import type { ReservedMover } from "./reservedMover";
import type { ChatAttachments, ChatDetachPort, ChatNoteGate, ChatQueueGate, ChatTaskLinker, ChatTaskOf, ChatTrustGate, ProviderHandoffPort, ProviderSwitchPort } from "./ports";
import type { ChatRunner } from "./run/runner";
import type { RunnerDeps } from "./run/runnerTypes";
import type { TurnContributor } from "./run/turn/contributor";
import type { ProjectPurgeStep } from "./sessions/projectTrash";
import type { SessionsUsedElsewhere, SiblingSessionCheck } from "./sessions/siblingSessions";
import type { SessionTrash } from "./sessionSwitch";
import type { FileSnapshots } from "./snapshots/fileSnapshots";
import type { ChatStoreDeps } from "./stores";
import type { StorageApi } from "@/features/storage/core/index";
import type { ChatRemover } from "./tools/aiChatRemove";

export interface ChatDeps {
  /** 使用容量の登録先 */
  storage: StorageApi;
  trash: TrashApi;
  projects: ProjectsApi;
  groups: GroupsApi;
  /** 定型文に足す（AI の add_snippet。上の snippets の店を組み立てが渡す） */
  snippets: ChatStoreDeps["snippets"];
  ai: AiApi;
  /** 添付の API（保存先・送る文と回答に添付のパスを書き添える・消したチャットの添付を消す。attachments が実装する） */
  attachments: ChatAttachments;
  /** AI を替えたあとの引き継ぎの状態（providerSwitch の createProviderHandoffs。起動したときの確かめがこの中で走るので、組み立てが先に作って渡す） */
  providerHandoff: ProviderHandoffPort;
  /** 全部の機能が出した AI のツールの組（CoreFeature.aiTools。実行ごとに引く。組み立てが集める） */
  aiTools: () => readonly AiToolGroup[];
  /** Kickoff の中を探して開く AI のツール（下の palette。チャットの所と画面への頼み方を登録する） */
  palette: PaletteApi<Project>;
}

export interface ChatEnv extends Pick<RunnerDeps, "reconnect" | "usageLimit" | "editHoldTtlMs"> {
  /** 前のコアの終わり方（作業中のまま残ったチャットを中断にする文を選ぶ。省けばアプリの終了） */
  recoveredReason?: RecoveredReason;
  /** ほかの Kickoff（製品版と開発版）が使っているセッション（null は調べない） */
  sessionsElsewhere: SiblingSessionCheck | null;
  /** 置いた kickoff-trash（置かなければ、AI に rm の代わりを渡さない） */
  trashCommandFile?: string;
  /** AI の操作ツールの MCP の URL の頭（http://127.0.0.1:<ポート>） */
  mcpBaseUrl: string;
  /** 作業の始めと終わりにファイルの控えを取るか（省けば取る。テストは切って、控えを確かめるものだけ取る） */
  fileSnapshots?: boolean;
}

export interface ChatApi {
  /** chat の店の束（仮の形。上の機能がチャット・記録を読む） */
  store: ChatStoreDeps;
  runner: ChatRunner;
  approvals: ApprovalCenter;
  /** 移る予約の元に選んだブランチの守り（ブランチを消す機能が、消す前に見る） */
  moveBases: MoveBases;
  /** いまの書きかけの返答（チャットの詳細の streaming_text） */
  streamingText(chatId: number): string | null;
  /** AI の操作ツールを実行ごとの鍵で出すコアの MCP サーバー（HTTP の土台の /mcp/<名前>） */
  mcpTools: McpToolHost;
  /** チャットのアーカイブ・削除（AI の archive_chat・delete_chat） */
  chatRemover: ChatRemover;
  /** 子孫も一緒に Kickoff のゴミ箱へ入れる（どれかが作業中なら投げる）。入れたゴミ箱の行の ID を返す */
  trashChat(chat: Chat): string;
  /** 新しいチャットを作って最初の依頼を送る（チャットのルートと同じ確かめ・ワークツリーの作り方。上の機能のボタンから） */
  startNewChat: StartNewChat;
  /** ファイルの控え（作業の始めと終わりに取り、巻き戻しでファイルを戻す。取らない設定なら null） */
  fileSnapshots: FileSnapshots | null;
  /** ノートとノートのチャットの行き来（notes が呼ぶ。動かした・ゴミ箱へ入れたノートのチャットを付け替える・一緒に入れる） */
  noteChats: NoteChatLink;
  sessionsElsewhere?: SessionsUsedElsewhere;
  /** 乗り換えた古い会話記録をゴミ箱へ入れる（ほかの Kickoff が使っていれば入れない。作業場所を移すときも） */
  sessionTrash: SessionTrash;
  /** 子チャットを親から外す関数を受ける（childChats が createChildChats の中で登録する。AI の update_chat の parent_id） */
  provideDetach(port: ChatDetachPort): void;
  /** チャットに添えるタスク（Chat の task）を決める関数を受ける（tasks が createTasks の中で登録する。なければどのチャットも null） */
  provideTaskOf(fn: ChatTaskOf): void;
  /** チャットに添えるタスク。決められなければ投げる（Chat の task は null になる。「タスクがない」と取り違えると困る判定で使う） */
  requireTaskOf: ChatTaskOf;
  /** 新しいチャットを作るときにタスクへつなぐ関数を受ける（tasks が createTasks の中で登録する。なければ task_number を断る） */
  provideTaskLinker(linker: ChatTaskLinker): void;
  /** AI の切り替えの準備と確定を受ける（providerSwitch が createProviderSwitch の中で登録する） */
  provideProviderSwitch(port: ProviderSwitchPort): void;
  /** プロジェクトの信頼の門を受ける（projectTrust が createProjectTrust の中で登録する。なければ、どのチャットも始めてよい） */
  provideTrustGate(gate: ChatTrustGate): void;
  /** ノートの準備を待つかの答えを受ける（meetingRecording が createMeetingRecording の中で登録する。なければ待たない） */
  provideNoteGate(gate: ChatNoteGate): void;
  /** 自動の再開（つながった・枠が戻った）を保留にするチャットかの答えを受ける（tasks が createTasks の中で登録する。なければ、どのチャットも再開する） */
  provideResumeHold(held: (chatId: number) => boolean): void;
  /** 予約した作業場所を用意して移る関数を受ける（workplaceMove が createWorkplaceMove の中で登録する。なければ、移してから送る予約はできない） */
  provideReservedMover(mover: ReservedMover): void;
  /** 送信待ち行の送信直前照合ゲートを登録する（tasks が createTasks の中で登録する） */
  registerQueueGate(gate: ChatQueueGate): void;
  /** 実行に足すもの（環境変数・フォルダ・システムプロンプトの節・添える文脈・作業の終わりにすること）を登録する（上の機能が createX の中で呼ぶ。AI のツールは CoreFeature.aiTools） */
  addTurnContributor(c: TurnContributor): void;
  /** チャットを消したとき（作業中の状態を捨てたあと。上の機能がチャットごとの覚えを捨てる） */
  onForget(fn: (chatId: number) => void): void;
  /** 送る指示を受けたとき（本文の user_view はそのまま渡す。形を確かめるのは聞く側。fromHost = この Mac の画面から送った） */
  onUserSend(fn: (chatId: number, extras: { user_view: unknown; fromHost: boolean }) => void): void;
  /** チャットを本当に消したあとの後片付けを足す（上の機能が登録する。AI の SQL の CSV・外の画像の覚えを消すなど） */
  onChatsPurged(fn: (chatIds: number[]) => void | Promise<void>): void;
  /** プロジェクトを本当に消すときの後片付けを足す（notes が登録: 確かめで「一緒に消す」を選んだら AI に見せないノートを消す） */
  addProjectPurgeStep(step: ProjectPurgeStep): void;
  /** ルートの :chatId の引き当て（番号でなければ 400・なければ 404「チャットが見つかりません」。ゴミ箱のチャットは見えない） */
  chatParam: Param<Chat>;
  /** チャットの名前をまとめて引く（ゴミ箱のチャットも。もうないチャットは入れない） */
  titlesOf(ids: readonly number[]): Map<number, string>;
  /** 性能の記録（診断）に載せる DB の様子（ファイルの大きさ・チャットと記録の数・記録の多いチャット） */
  stats(): DatabaseStats;
}
