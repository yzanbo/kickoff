// 実行の殻が受けるもの（RunnerDeps）と、ほかの機能に出す API（ChatRunPort）の宣言。組み立ては runner.ts
import { type InternalSendOptions } from "./queueWindow";
import type { Reservations } from "./reservations";
import type { HoldTarget } from "./workplaceHolds";
import type { ReservedMover } from "@/features/chat/core/reservedMover";
import type { WorkplaceHold } from "@/features/chat/core/holdMark";
import type { IdleChat, IdleChatOptions, IdleChatsOptions } from "./idle";
import type { TurnOutcome } from "@/features/chat/core/run/machine/types";
import { type TurnEndKind, type TurnEndTask } from "@/features/chat/core/turnEnd";
import type { StartChatInput } from "@/features/chat/core/input";
import type { ApprovalCenter } from "@/features/chat/core/approvals";
import type { ChatRemover } from "@/features/chat/core/tools/aiChatRemove";
import { LateToolAnswers } from "@/features/chat/core/tools/lateTools";
import type { SessionTrash } from "@/features/chat/core/sessionSwitch";
import type { ChatStoreDeps, SessionCopyStores } from "@/features/chat/core/stores";
import type { ChatAttachments, ChatDetachPort, ChatNoteGate, ChatTrustGate, ProviderHandoffPort, ProviderSwitchPort, TrustCheck } from "@/features/chat/core/ports";
import type { TurnContributor } from "@/features/chat/core/run/turn/contributor";
import type { AgentProvider, ProviderKeyVault, UsageMonitor } from "@/features/ai/core/index";
import type { TrashCommand } from "@/features/trash/core/index";
import type { McpToolHost } from "@/foundation/core/aiTools/host";
import type { AiToolGroup } from "@/foundation/core/aiTools/tool";
import type { Bus } from "@/foundation/core/bus";
import { type Clock } from "@/foundation/core/clock";
import type { Log } from "@/foundation/core/kernel";
import type { ChatLive, PrepareReason, QueueState } from "@shared/chat/chatLive";
import { type Chat } from "@shared/chat/types";
import type { SendBody, SendResult } from "@shared/chat/send";
import type { Occupied } from "@shared/foundation/workplaceHold";
import type { ProviderId } from "@shared/settings/types";

/** 殻と 1 回の実行が使うもの（createChat が組む。上の機能の API は登録で受ける） */
export interface RunnerDeps {
  /** 時計（省けば本物。作業を始めた時刻・書き直しの持ち時間・行の時刻） */
  clock?: Clock;
  store: Pick<ChatStoreDeps, "chats" | "events" | "outbox" | "returnedDrafts" | "settings" | "projects" | "groups" | "aiDefaults" | SessionCopyStores>;
  approvals: ApprovalCenter;
  providers: Record<ProviderId, AgentProvider>;
  /** 添付の API（保存先・送る文に添付のパスを書き添える。attachments が実装する。なければ添えない） */
  attachments?: ChatAttachments;
  bus?: Bus;
  /** 使用状況の見張り（実行中の支払いの知らせを渡す・使用枠が戻ったかを確かめる） */
  usage: UsageMonitor;
  /**
   * AI に渡す kickoff-trash（rm の代わりに Kickoff のゴミ箱へ入れる。trash/command.ts）。あれば PATH などを渡す（rm・git clean などを断る守りは guard が付ける）。
   * なければ（置けなかった・テスト）渡さない
   */
  trashCommand?: TrashCommand;
  /** 乗り換えた古い会話記録をゴミ箱へ入れる（なければ乗り換えても古い記録は残す） */
  sessionTrash?: SessionTrash;
  /** チャットのアーカイブ・削除（AI の archive_chat・delete_chat。殻を作ったあとで provide が渡す。なければそのツールを出さない） */
  chatRemover?: ChatRemover;
  /** コアの MCP サーバー（AI の操作ツールを実行ごとの鍵で出す。なければツールを出さない（テスト）） */
  toolHost?: Pick<McpToolHost, "open">;
  /** 上の機能が出した AI のツールの組（実行ごとに引く。組み立てが全部の機能の CoreFeature.aiTools を集める。chat の組と同じ並びで出す） */
  aiTools?: () => readonly AiToolGroup[];
  /** AI の API キー（設定でログインの仕方を API キーにした AI に渡す。なければいつもサブスク） */
  providerKeys?: ProviderKeyVault;
  /** AI の切り替えの準備と確定（providerSwitch が chat.api.provideProviderSwitch で登録する。なければ切り替えられない） */
  providerSwitch?: ProviderSwitchPort;
  /** AI を替えたあとの引き継ぎの状態（providerSwitch が実装し、組み立てが渡す。なければ引き継ぎはないものとする） */
  providerHandoff?: ProviderHandoffPort;
  /** 子チャットを親から外す関数（childChats が chat.api.provideDetach で登録する。なければ AI の update_chat は親から外せない） */
  detach?: ChatDetachPort;
  /** プロジェクトの信頼の門（projectTrust が chat.api.provideTrustGate で登録する。なければ、どのチャットも始めてよい） */
  trustGate?: ChatTrustGate;
  /** ノートの準備を待つかの答え（chat.api.provideNoteGate で登録する。なければ待たない） */
  noteGate?: ChatNoteGate;
  /** 自動の再開（つながった・枠が戻った）を保留にするチャットか（chat.api.provideResumeHold で登録する。人が押した再開は止めない） */
  resumeHeld?: (chatId: number) => boolean;
  /** 予約した作業場所を用意して移る関数（workplaceMove が chat.api.provideReservedMover で登録する。なければ予約できない） */
  reservedMover?: ReservedMover;
  /** 上の機能が登録した、実行に足すもの（chat.api.addTurnContributor。登録の順に並べ、実行ごとに order の順に集める） */
  contributors?: TurnContributor[];
  /** つながったかの確かめ方と間隔（テストで差し替える） */
  reconnect?: { check?: (url: string) => Promise<boolean>; intervalMs?: number };
  /** 使用枠が戻ったかを確かめる時計と間隔（テストで差し替える） */
  usageLimit?: { now?: () => number; checkMs?: number };
  /** 書き直している印の持ち時間（テストで差し替える） */
  editHoldTtlMs?: number;
  /** 前回の終了で作業の途中で止まったチャット（store.chats.recoverInterrupted が返す印のあるもの。起動したときの再開の確かめで「続ける」を選べる） */
  interrupted?: number[];
  /** 出来事・変わった項目・命令を 1 行ずつ書く関数（KICKOFF_RUN_TRACE=1 のとき） */
  trace?: (line: string) => void;
  /** 失敗したときに戻す手順の失敗を書く関数（省けば console） */
  log?: Pick<Log, "warn">;
  /** 先に答えたツールの結果を次の指示で伝える受け手（殻が作って 1 回の実行に渡す。外からは渡さない） */
  lateTools?: Pick<LateToolAnswers, "forTurn">;
}

/** 殻を作ったあとで受ける登録先（上の機能が登録するもの・殻を使うもの） */
export type RunnerProvided = Pick<RunnerDeps, "aiTools" | "detach" | "providerSwitch" | "chatRemover" | "trustGate" | "noteGate" | "reservedMover" | "resumeHeld">;

/** 作業場所を移してから送る予約のうち、ほかの機能に出すもの（reservations.ts） */
export type ReservationPort = Pick<Reservations, "reservationOf" | "planMove" | "addReserved" | "reserveMove" | "startReservation" | "cancelReservation" | "cancelReservations" | "dropOutdated" | "allReservations" | "requireNoReservation" | "isUnplaced" | "requirePlaced" | "onReservationFailed">;

/** ほかの機能に出す API（作業中か・作業中の様子・送る・送信待ちを止める・用意して確定する・作業の終わりの予約・作業の始まりと終わりの知らせ） */
export interface ChatRunPort extends ReservationPort {
  isBusy(chatId: number): boolean;
  busyChats(): { id: number; title: string }[];
  /** チャットに触れない理由（作業中・作業場所の片付け中。いくつかを続けて変える前に、全部を見るのに使う） */
  occupiedBy(chatId: number): Occupied | null;
  requireIdle(chatId: number, action: string, own?: WorkplaceHold): void;
  /** requireIdle に加えて、作業場所を移す予約が残っていても 409（しまう・消す・巻き戻すなど、予約を置き去りにする操作の前に） */
  requireNoWork(chatId: number, action: string, own?: WorkplaceHold): void;
  /** 作業場所の片付け中の印を付ける・使い始めていると登録する（workplaceHolds.ts） */
  holdWorkplace(target: HoldTarget): WorkplaceHold;
  enterWorkplace<T>(folder: string | null | undefined, fn: () => Promise<T>): Promise<T>;
  live(chatId: number): ChatLive;
  queueState(chatId: number): QueueState;
  start(input: StartChatInput): Promise<Chat>;
  /** 送る関数 1 本（when: now = 止めずに伝える / later = 作業中なら送信待ちへ / 省けば作業中は 409） */
  message(chatId: number, body: SendBody, internal?: InternalSendOptions): Promise<SendResult>;
  /** 作業中でないと確かめてから準備の段階で用意して確定する（失敗なら戻す。idle.ts。作業場所の移動が使う） */
  withIdleChat<T>(chatId: number, why: PrepareReason, action: string, fn: (h: IdleChat) => Promise<T>, opts?: IdleChatOptions): Promise<T>;
  /** いくつかのチャットを、まとめて作業中に数えている間に行う（子孫ごとほかのプロジェクトへ移すとき。1 件でも作業中なら、何もせずに 409） */
  withIdleChats<T>(chatIds: readonly number[], why: PrepareReason, action: string, fn: () => Promise<T>, opts?: IdleChatsOptions): Promise<T>;
  /** 作業の終わりに行う予約（turnEnd.ts） */
  reserveAtTurnEnd(chatId: number, task: TurnEndTask): boolean;
  cancelTurnEnd(chatId: number, kind: TurnEndKind): TurnEndTask | null;
  hasTurnEnd(chatId: number, kind?: TurnEndKind): boolean;
  retryTurnEnds(): void;
  reservedFolders(): Set<string>;
  reservedBases(): { chatId: number; ref: string }[];
  renameReservedBase(chatId: number, from: string, to: string): void;
  /** 利用者が予約した移す先の作業フォルダ（まだ移っていないもの） */
  plannedFolders(): { chatId: number; folder: string; newBranch: string | null }[];
  /** その作業場所とチャットの AI を動かしてよいか（プロジェクトの信頼の門。AI の CLI を動かして会話を写す前に、continuation.ts の copyPlanOf へ渡す） */
  trustOf(chat: Pick<Chat, "project_id" | "worktree_path" | "provider">): TrustCheck;
  /** 予約した移動のあとの続きの指示を出す箱に置く（止めていて送らないときはお知らせを残す。@shared/chat/outbox の placeContinuation） */
  continuation(chatId: number, text: string, afterFinish: boolean): void;
  /** 終えるのを待つ間（on）は作業を止めておき、開き直したら（off）続けるかを聞く（quitPause.ts） */
  pauseForQuit(on: boolean): void;
  forget(chatId: number): void;
  /** 作業を動かし始めた・1 回の実行が終わった（作業の終わりにすることより前。やめる関数を返す） */
  onTurnStarted(fn: (chatId: number) => void): () => void;
  onTurnEnded(fn: (chatId: number, outcome: TurnOutcome) => void): () => void;
}
