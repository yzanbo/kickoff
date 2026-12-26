// chat が宣言し、上の機能が実装する登録先（chat は上の機能を読まない。組み立てが渡す）
import type { DatabaseSync } from "node:sqlite";
import type { HandoffState } from "@shared/chat/chatLive";
import type { ChatTask } from "@shared/chat/chatTask";
import type { Attachment, Chat, FileAttachment, QueuedMessage } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { ProviderId } from "@shared/settings/types";
import type { ProjectMcpRef } from "@/features/ai/core/index";
import type { TrustHold } from "@/features/chat/core/run/machine/types";

/** 添付（attachments が実装する） */
export interface ChatAttachments {
  /** 添付の保存先（AI が読めるフォルダに足す） */
  readonly dir: string;
  /**
   * 送る文に添付のパスを書き添える（エージェントはファイルを読むツールで読む。中身は書かない）。種類ごとに見出しを分ける:
   * ファイル・ノート（写しと、そのプロジェクトのノートのフォルダの元のノートのパス）・「AI に渡す」で取ったもの。見つからない添付は書かない
   */
  promptNote(text: string, attachments: Attachment[], project: Project | null): Promise<string>;
  /** 添付のファイルの場所（見つからなければ null） */
  locate(attachment: Attachment): Promise<string | null>;
  /** 文をファイルにして添付の置き場に置き、その添付と場所を返す（記録で引き継ぐ会話の全文。AI がファイルを読むツールで読む） */
  saveText(name: string, text: string): Promise<{ attachment: FileAttachment; path: string }>;
  /** AI からの質問への回答に、質問ごとに添えた添付のパスを書き添える（見つからない添付は書かない。複数選ぶ質問は最後の答えに） */
  answers(answers: Record<string, string | string[]>, attachments: Record<string, Attachment[]> | undefined): Promise<Record<string, string | string[]>>;
  /** 本当に消したチャットの添付のうち、どこからも使われなくなったものを消す（見つからない・消せないものは飛ばす） */
  discard(ids: string[]): Promise<void>;
}

/** 子チャットを親から外す（childChats が実装する。AI の update_chat の parent_id。断るときは理由の文で投げる） */
export interface ChatDetachPort {
  /** parentId が null なら親のないチャット（groupId のグループへ）、先祖の ID ならその子に上げる。外したあとのチャットを返す */
  detach(chat: Chat, target: { parentId: number | null; groupId?: number | null }): Chat;
}

/** プロジェクトの信頼の門の答え（hold: AI を動かさせない理由。null なら動かしてよく、stopped の作業場所の MCP を止めて動かす） */
export interface TrustCheck {
  hold: TrustHold | null;
  stopped: ProjectMcpRef[];
}

/**
 * プロジェクトの信頼の門（projectTrust が chat.api.provideTrustGate で登録する。なければ、どのチャットも始めてよい）。
 * 実行の決まり（step）が新しい作業を始める直前と、新しいチャットの最初の依頼の前、AI の CLI を作業場所で動かして会話を写す前（copyPlanOf）に呼ぶ
 */
export interface ChatTrustGate {
  /** その作業場所とチャットの AI を動かしてよいか（作業場所の設定ファイルを読む） */
  checkOf(chat: Pick<Chat, "project_id" | "worktree_path" | "provider">): TrustCheck;
}

/** AI の切り替えの準備と確定（providerSwitch が実装する。段取り = 作業中でないと確かめる・準備の段階・送信待ちの形の確かめは chat の殻） */
export interface ProviderSwitchPort {
  /** 会話と Git の状態を準備して、担当 AI・区切り・次に送る資料をまとめて書く（requireStable: 準備の前後で自分の番のままか確かめる） */
  commit(input: { chatId: number; expectedProvider: ProviderId; target: ProviderId; queueWasPaused: boolean; queuedIds: string[] }, requireStable: () => void): Promise<{ chat: Chat; warning: string | null }>;
  /** 準備に失敗した引き継ぎを、切り替えた時点までの記録から組み直す（claim: 記録した指示を送り直す） */
  retry(chatId: number, claim: boolean, requireStable: () => void): Promise<{ warning: string | null }>;
}

/** AI を替えたあとの引き継ぎ（いまの引き継ぎだけ。資料は providerSwitch の contributor が添える） */
export interface PendingProviderHandoff {
  /** 切り替えた区切り（provider_switched）の記録 */
  eventId: number;
  /** 引き継ぐ先の AI */
  provider: ProviderId;
  state: HandoffState;
}

/**
 * 引き継ぎの状態の API（providerSwitch が実装し、組み立てが chat を作るときに渡す。起動したときの確かめが chat を作る中で走るため）。
 * 殻の決まりの門・作業中の様子・やり直し・消去・会話記録の片付けが読む
 */
export interface ProviderHandoffPort {
  /** そのチャットのいまの引き継ぎ（なければ null） */
  pending(chatId: number): PendingProviderHandoff | null;
  /** AI を切り替えられない理由（引き継ぎの途中。切り替えてよければ null） */
  blocksSwitch(chatId: number, current: ProviderId): string | null;
  /** 引き継ぎのやり直しに失敗した（resend = 記録した指示を送り直していた。どちらも再試行を待つ） */
  failed(chatId: number, eventId: number, error: string, resend: boolean): void;
  /** 受信不明の引き継ぎを、利用者が承知して送り直す（状態が変わっていれば false） */
  confirmResend(chatId: number, eventId: number): boolean;
  /** 起動のとき: 送っている途中で終わった引き継ぎを受信不明にする */
  onBoot(): void;
  /** コンテキストを消去した: 離れた AI のセッションの覚えを捨てる（戻しても消去前の会話を再開しない） */
  cleared(chatId: number): void;
  /** 巻き戻して fromEventId から後ろの記録を消した: 消した記録まで引き継いだ離れた AI のセッションの覚えを捨てる（戻しても消した会話を再開しない） */
  rewound(chatId: number, fromEventId: number): void;
  /** そのチャットが覚えている離れた AI のセッション（会話記録の片付けで、使っているものとして数える） */
  sessionsOf(chatId: number): { session_id: string; provider: ProviderId }[];
  /** どれかのチャットが離れた AI のセッションとして覚えている ID（会話記録を片付けるかの判定） */
  rememberedSessions: SessionHolderIds;
}

/**
 * ids のうち、chat の表のほかで持っているセッションの ID（db を渡せば、ほかの Kickoff の DB（読むだけで開いたもの）で調べる。表がないなど読めなければ投げる）
 */
export type SessionHolderIds = (ids: readonly string[], db?: DatabaseSync) => Set<string>;

/**
 * チャットに添えるタスクを決める（tasks が実装する。chat はタスクの表を読めないので、決め方だけを受ける）。
 * 店のチャットの task は、読まれたときにこれで決める（登録がなければ null）。決められなければ投げる（null は「タスクがない」）
 */
export type ChatTaskOf = (chat: Chat) => ChatTask | null;

/**
 * 作るチャットをタスクに直につなぐ（tasks が実装する。タスクの「＋」で始めた新しいチャット）。check は作る前の確かめ（タスクがなければ投げる。
 * 作ってから断らないため）、link は作ったあと・最初の作業の前（最初の作業の文脈にタスクの中身が入るように）
 */
export interface ChatTaskLinker {
  check(project: Project, number: number): void;
  link(project: Project, number: number, chatId: number): void;
}

/**
 * ノートの準備を待つ（上の機能が chat.api.provideNoteGate で登録する。なければ待たない）。
 * 待っている間にそのノートのチャットへ送った指示は、送信待ちに留める。準備が済んだら、登録した機能が runner.recheckNote で知らせる
 */
export interface ChatNoteGate {
  /** 待つなら「〇〇が終わったら」までの文、待たなければ null。様子を配るたびに呼ばれるので DB を見るだけにし、投げない */
  waitOf(chat: { project_id: number; note_path: string }): string | null;
}

/**
 * 印のある指示の送る直前の照らし合わせの答え（ok: false なら送らない。reason は新しく送った指示を断る 409 の文、
 * notice は送信待ちから外した行の知らせとしてチャットに残す文。hold = いまは送れないだけのもの: 送信待ちから出した行なら、
 * 外さずに先頭へ戻して送信待ちを止める。keep = 作業場所を移し終えた予約なら、外さずに送らないで残す。予約では hold も keep と同じに扱う）
 */
export type QueueGateCheck = { ok: true } | { ok: false; reason: string; notice: string; hold?: boolean; keep?: true };

/** いつ・どの作業場所で動くものとして照らし合わせるか（before_move = 作業場所を用意して移る前・send = 送る直前。worktree_path = そのとき動く作業場所。null = 本体） */
export interface QueueGateAt {
  when: "before_move" | "send";
  worktree_path: string | null;
}

/**
 * 印（QueuedMessage.gate）のある指示の、送る直前の照らし合わせ（tasks が chat.api.registerQueueGate で登録する。印の kind ごと）。
 * startTurn が組み立てる前に check を呼び、合わなければ送らない（送信待ちから出した行は、hold でなければ戻さずに外して notice を残し、次を送る）。
 * 送る直前に onStart を呼ぶ。人が送信待ちから消した行（remove・clear）は onRemoved で知らせる（失敗しても消すのは止めない）。
 * 作業場所を移す予約の行がなくなるときは、行を消すのと同じトランザクションの中で onCancelled を呼ぶ（同期だけ。cancelled = 取りやめた・stale = 依頼が古くなった）。
 * ほかのチャットの様子を変えるなど、確定したあとで行うことは、関数にして返す
 */
export interface ChatQueueGate {
  readonly kind: string;
  check(chat: Chat, item: QueuedMessage, at: QueueGateAt): Promise<QueueGateCheck>;
  onStart?(chat: Chat, item: QueuedMessage): Promise<void> | void;
  onRemoved?(item: QueuedMessage): void;
  onCancelled?(item: QueuedMessage, why: "cancelled" | "stale"): (() => void) | void;
}
