// チャットの実行の状態・出来事・命令の型（純粋。Node・店・時計を読まない）。出来事を受けて次の状態と命令を返すのは step.ts
import type { CompactTrigger } from "@shared/ai/turnEvents";
import type { HandoffState, PrepareReason, RestartResumeAction, RestartResumeState } from "@shared/chat/chatLive";
import type { MessageMarks } from "@shared/chat/chatEvent";
import type { Outbox } from "@shared/chat/outbox";
import type { QueueCommand } from "@shared/chat/queueCommand";
import type { MoveReservation, ReservationWait, ReservedRow, StatusBefore } from "@shared/chat/reservation";
import type { Attachment, QueuedMessage, QueueGateMeta, RunOptionsPatch, WorkChain } from "@shared/chat/types";

/** 作業の種類（ふつうの指示・手で圧縮する前の圧縮前指示・手で圧縮する実行・圧縮後指示の作業・再開） */
export type TurnKind = "message" | "pre_compact" | "compact" | "post_compact" | "resume";

/** いまの作業に「いま」を足す関数: まだ / 足せる / 入力が閉じた（作業が終わるまで預かる）/ 手で圧縮する実行（足さない） */
export type TellGate = "opening" | "open" | "closed" | "never";

/**
 * 作業の中の圧縮の様子。圧縮前指示から圧縮が終わるまで・作業中に手で頼んだ圧縮・圧縮中は、
 * 同じ作業の中で重なることがある（手で圧縮する実行・圧縮前指示のあとの自動の圧縮は、待つ間と圧縮中が重なる）ので、
 * 1 つの段階にせず並べて持つ
 */
export interface Compaction {
  /** 圧縮前指示を送ってから、圧縮が終わるまで（最後まで終わってまだ圧縮していなければ、続けて圧縮する） */
  awaiting: boolean;
  /** 作業中に手で頼んだ圧縮の圧縮前指示を足した（この作業が最後まで終わったら、手で頼んだ圧縮として圧縮する） */
  afterTurn: boolean;
  /** 圧縮中（始めた時刻は終わるまで変えない） */
  running: { since: string; trigger: CompactTrigger } | null;
}

/** AI の切り替えの引き継ぎの門（DB の写し。null = 引き継ぎなし。状態は @shared/chat/chatLive の HandoffState） */
export type ProviderHandoffGate = null | HandoffState;

/** 1 回の実行の終わり方（次に何をするかを決める） */
export interface TurnOutcome {
  status: "completed" | "failed" | "cancelled";
  /** 通信の切断で失敗した（つながったら自動で再開する） */
  network: boolean;
  /** 通信の切断で止まったサブエージェント（再開するときに、続きから再開するよう頼む） */
  stoppedAgents?: StoppedAgent[];
  /** 同じく、続きから再開を頼むワークフローの名前（どれを頼むかは、送るときに記録から選び直す） */
  stoppedWorkflows?: string[];
  /** 使用枠の上限で止まった（枠が戻ったら、続けるかを聞く。resetsAt: 戻る時刻。分からなければ null） */
  usageLimit?: { resetsAt: string | null };
}

/** 通信の切断で止まったサブエージェント（SendMessage の宛先と名前） */
export interface StoppedAgent {
  agentId: string;
  description: string;
}

/**
 * 作業の段階: 作業していない / 送る準備（理由。確かめてから動かし始めるまで・長い準備の間。locked = 予約した移動が会話を写し始めたので、もう取りやめられない）/ 作業中（種類・「いま」を足す関数・圧縮の様子・
 * 止めるよう頼んだか・足している途中の行）/ 作業の終わりにすること（予約した作業場所の移動）が済むのを待つ（then: 済んだら続けること。殻が済んだら settled を渡す）。
 * 作業していない以外はどれも作業中に数える（chats.status は作業していないに戻ったときに結果を書く = 画面とコアが同じ時刻に「終わった」になる）
 */
export type Phase =
  | { kind: "idle" }
  | { kind: "preparing"; why: PrepareReason; stopRequested: boolean; locked?: true }
  | { kind: "turn"; id: string; turn: TurnKind; tell: TellGate; compaction: Compaction; stopRequested: boolean; telling: string | null; compactBy: CompactTrigger | null }
  | { kind: "settling"; then: AfterTurn; stopRequested: boolean };

/** 作業中の段階 */
export type TurnPhase = Extract<Phase, { kind: "turn" }>;

/** 出す箱の列（now = 預かり、later = 送信待ち） */
export type Lane = "now" | "later";

/** 見張って待つ条件: つながる（AI の API に届く）・時計がその時刻（ミリ秒）を過ぎる */
export type WatchedWait = { kind: "online" } | { kind: "clock"; at: number };

/** 待つ条件: 見張る条件か、作業場所の片付けが終わる（片付け中に「再開する」と答えたとき。印が外れた知らせで再開する） */
export type WaitFor = WatchedWait | { kind: "workplace" };

/**
 * 止まったあとの再開の段取り（通信の切断・使用枠の上限。決まりは recovery.ts）。止まった理由に関係なく 1 つで持つので、続けて別の理由で止まっても、
 * 止めた送信待ちを引き継ぐ。保存しない（アプリを終えたら外れ、起動したときの確かめで聞く）
 */
export interface RecoveryGate {
  reason: "reconnect" | "usage_limit";
  /** Kickoff が送信待ちを止めている（利用者が止めていたものは含めない。送信待ちが空になったら外れる） */
  holds: boolean;
  /** いまの手順: 条件を待つ（満たしたら再開する・聞く）/ 枠の戻る時刻を調べている / 聞いている / 再開の指示を送っている / 何もしない（お知らせだけ） */
  step: { at: "wait"; for: WaitFor; then: "resume" | "ask" } | { at: "lookup" } | { at: "asking" } | { at: "resuming" } | { at: "idle" };
  /** 続けて自動で再開した回数（通信の切断が続いている間だけ数える） */
  attempts: number;
  /** 通信の切断で止まり、まだ再開を頼んでいないサブエージェント（作業 ID → 名前。通信の切断が続いている間だけ覚える） */
  agents: Record<string, string>;
  /** つながったら続きから再開を頼むワークフローの名前（文に出すだけ） */
  workflows: string[];
}

/** 送信待ちを自動で送らない、Kickoff の理由（門。outbox.paused = 利用者が止めた、とは分けて持ち、保存しない） */
export interface Gates {
  /** 止まったあとの再開の段取り（送信待ちを止めているのは holds のとき） */
  recovery: RecoveryGate | null;
  /** 起動したときの再開の確かめを待っている（答えるまで続けない・送信待ちを送らない） */
  restart: RestartResumeState | null;
  /**
   * プロジェクトの信頼の門が、始めようとした作業を止めて送信待ちに留めた（送信待ちの見出しに出すだけ。門の答えは作業場所を読むので、
   * 画面に配るたびには聞かず、始めようとしたときの答えを覚える。始めた・送信待ちが空になったら外す）
   */
  trust: boolean;
  /**
   * 作業場所の片付け中の印が、始めようとした作業を止めて留めた。印が外れたときに見直すのは、これの付いたチャットだけ
   * （ほかの理由で前から止まっていた送信待ちを、片付けのあとで勝手に送らない）
   */
  workplace: boolean;
  /** ノートの準備を待つので、始めようとした作業を留めた。準備が済んだときに見直すのは、これの付いたチャットだけ（理由は workplace と同じ） */
  note: boolean;
}

/**
 * プロジェクトの信頼で、新しい作業を始めさせない理由（message: 断るときの文。awaits: 人の答えを待つ理由 = 始めさせないものがあればチャットを回答待ちにする。
 * 信頼していない・使わないにしたは、答えを変えるまで待たない）
 */
export interface TrustHold {
  message: string;
  awaits: boolean;
}

/**
 * 出す箱から取り出して、発言を記録するまで送っている途中の行（from: 送信待ちの順が来た・預かり・送信待ちの［すぐ送る］）。
 * 保存する箱には元の列の先頭に戻して書く（machine/sending.ts の savedBoxOf）
 */
export interface SendingRow {
  item: QueuedMessage;
  from: "queue" | "held" | "picked";
}

/** 1 つのチャットの実行の状態（保存するのは出す箱・送っている途中の行・一続きの作業だけ） */
export interface ChatRunState {
  phase: Phase;
  outbox: Outbox;
  /** 送っている途中の行（なければ null。箱に入れずに新しく送った指示は入らない） */
  sending: SendingRow | null;
  /** 画面で書き直している行（書き直しを始めた列ごと。預かりの行は、送信待ちへ移っても now に数えたまま。送る順が来ても、書き直しが終わるまでその行から後ろは送らない） */
  editing: Record<Lane, string[]>;
  gates: Gates;
  /** いま・最後に動かした作業の一続きの作業（まだ動かしていなければ null）。止まった作業を続けるときに引き継ぐ */
  chain: WorkChain | null;
}

/** 作業の終わりのあとに続けること（続けて圧縮するならそのきっかけ・預かりと送信待ちを送ってよいか） */
export interface AfterTurn {
  compact: CompactTrigger | null;
  send: boolean;
}

/** 読むだけの入力（時刻と ID も外から渡す） */
export interface Env {
  now: string;
  newId: () => string;
  /** アプリを終えるところ（預かり・送信待ちを送らない） */
  shuttingDown: boolean;
  /** 会話がある（chats.session_id） */
  hasSession: boolean;
  /** 作業の終わりにすること（AI が予約した作業場所の移動）があるか */
  hasTurnEndTasks: boolean;
  /** AI の切り替えの引き継ぎの門 */
  providerHandoff: ProviderHandoffGate;
  /** 引き継ぎで選択を戻す送信待ちの行（AI を切り替えた記録の queued_ids。なければ空） */
  providerHandoffQueued: readonly string[];
  /** 圧縮前指示（設定・プロジェクト。なければ null） */
  preCompact: string | null;
  /** 前の圧縮・消去のあとで、もう圧縮前指示を送ったか（記録から導く） */
  preCompactSent: boolean;
  /** 通信が切れて止まったら、つながったときに自動で再開する（設定） */
  autoResumeOnReconnect: boolean;
  /** チャットが失敗で止まったままか（自分で動かしていれば、再開しない・聞かない） */
  chatFailed: boolean;
  /**
   * プロジェクトの信頼で、新しい作業を始めさせない理由（null = 始めてよい）。作業場所の設定ファイルを読むので、新しい作業を始める直前にだけ呼ぶ。
   * 始めさせない指示は送信待ちに置き、信頼したら送る（動いている作業に伝えるのは止めない。その作業はもう始まっている）
   */
  trustHold: () => TrustHold | null;
  /** 作業場所の片付け中の印が付いているか（workplaceHolds.ts）。付いている間は新しい作業を始めず、指示は順番も変えずに留める */
  workplaceHeld: () => boolean;
  /** ノートの準備を待つなら「〇〇が終わったら」までの文（待たなければ null）。人が送った指示と、送信待ちから出すものだけを留める */
  noteWait: () => string | null;
}

/** 送る指示 */
export interface NewSend {
  text: string;
  options: RunOptionsPatch;
  attachments: Attachment[];
  marks: MessageMarks;
  gate?: QueueGateMeta;
  /** 止まった作業を続ける指示（自動の再開）が引き継ぐ一続きの作業（省けば新しく始める） */
  chain?: WorkChain;
}

/** 予約の用意の終わり方（closing = 終了に入ったので、移り終えても頼む文を送らない。取りやめたときの error = 作りかけを片付けられなかった理由。行は残す） */
export type ReservedEnd =
  | { how: "moved"; closing: boolean }
  | { how: "failed"; error: string; fix: MoveReservation["fix"]; before: StatusBefore }
  | { how: "cancelled"; error: string | null }
  | { how: "stale"; notice: string };

/** なくなった予約（why: やめた・依頼が古くなった。moved: もう移り終えていた = チャットは移った先に残る） */
export interface ReservedGone {
  item: ReservedRow;
  why: "cancelled" | "stale";
  moved: boolean;
  /** 片付けずに外した作りかけの場所（会話に残す文。チャットごと消えるなら、画面のお知らせに出す） */
  leftover: string | null;
}

/** 出来事（利用者・API・プロバイダー・殻から。1 件ずつ step に渡す） */
export type RunEvent =
  /** 送る（idle = 作業中なら 409、now = 作業中なら止めずに伝える、later = 作業中なら送信待ちに入れる。hold なら作業していなくても入れる。queueBehindExisting なら空きチャットでも待ち行列があれば末尾へ積む。keepWhenHeld なら作業場所の片付け中でも断らずに送信待ちに留める = Kickoff が中から送るもの。fromUser = 人が送ったもので、ノートの準備を待つ間は送信待ちに留める） */
  | { type: "send"; when: "idle" | "now" | "later"; message: NewSend; hold?: boolean; queueBehindExisting?: boolean; keepWhenHeld?: boolean; fromUser?: true }
  /** 送っている途中の行の発言を記録した・送れずに外した（保存する箱からも消える） */
  | { type: "sending_done" }
  /** 送る準備をしていた行を、止めるよう頼まれたので送らずに、取り出した列の先頭へ戻す（線の位置も合わせる）。作業していないに戻る */
  | { type: "queue_restore_head"; item: QueuedMessage }
  /** 列を変える（命令を順に applyQueueCommand。now の行は預かりの書き直し・取り消し。1 つでも断られたら、どれも変えない） */
  | { type: "queue"; commands: QueueCommand[] }
  | { type: "queue_send"; mode: "now"; id: string }
  | { type: "queue_send"; mode: "all"; ids?: string[] }
  | { type: "queue_send"; mode: "in_order" }
  | { type: "editing"; lane: Lane; ids: string[] }
  | { type: "edit_hold_expired"; lane: Lane }
  | { type: "cancel" }
  | { type: "compact" }
  /** コンテキストを消去する（作業中なら予約。pump なら、消したあと送信待ちの次を送る） */
  | { type: "clear"; pump: boolean }
  /** 長い準備を始める・済んだ（next: 済んだあとに送信待ちの次を送る / 預かりの頭を送る） */
  | { type: "begin"; why: PrepareReason }
  | { type: "prepared"; next?: "send_next" | "deliver" }
  /** 殻が作業を動かし始めた（chain: 引き継ぐ一続きの作業。省けば新しく始める） */
  | { type: "turn_started"; turn: TurnKind; compactBy: CompactTrigger | null; chain?: WorkChain }
  /** プロバイダーの「いま」を足す関数ができた・なくなった */
  | { type: "tell_ready"; ready: boolean }
  /** 足した結果（drop: 文を組み立てられなかったので行を外す） */
  | { type: "tell_result"; id: string; ok: boolean; drop?: boolean }
  /** 作業中に手で頼んだ圧縮の圧縮前指示を、いまの作業に足せたか */
  | { type: "pre_compact_told"; ok: boolean }
  | { type: "compacting"; active: boolean; at: string; trigger: CompactTrigger }
  /** 圧縮した（記録を残したあと。post: 圧縮後指示の文、compactRun: 手で圧縮する実行の中） */
  | { type: "compacted"; post: string | null; compactRun: boolean }
  | { type: "pre_compact_injected" }
  | { type: "turn_ended"; outcome: TurnOutcome }
  /** 作業の終わりにすること（予約した作業場所の移動）が済んだ（続きは段階 settling の then。closing = 終了に入ったので、続きを始めない） */
  | { type: "settled"; closing: boolean }
  /** AI が予約した作業場所の移動のあとの続きの指示を置く（止めていれば送信待ちの頭） */
  | { type: "continuation"; text: string; afterFinish: boolean }
  /** 送信待ちの次を送る */
  | { type: "send_next" }
  /** 作業場所の片付け中の印が外れた（印のせいで留めたものだけを見直す） */
  | { type: "workplace_released" }
  /** 待っている再開をやめ、送信待ちは止めて残す（作業場所を片付ける・頼んだ作業をやめる） */
  | { type: "drop_waiting" }
  /** 再開の段取り: つながった・時計（ミリ秒）・枠の戻る時刻が分かった・再開するかに答えた・自動で再開しない・自分で送った・再開の指示を送り終えた */
  | { type: "online" }
  | { type: "clock"; now: number }
  | { type: "limit_found"; at: string | null }
  | { type: "answer_recovery"; allow: boolean }
  | { type: "stop_reconnect" }
  | { type: "forget_recovery" }
  | { type: "recovery_resumed" }
  /** 起動したときの確かめ: 自分で送った（作業を続けるかはもう聞かない）・答えた（agents・workflows: 続けるときに再開を頼む、止まったサブエージェントと、ワークフローの task_id） */
  | { type: "forget_interrupted" }
  | { type: "answer_restart"; action: RestartResumeAction; agents: { agentId: string | null; description: string }[]; workflows: string[] }
  /**
   * 起動したとき: 預かったまま残った指示を、送信待ちの頭へ移す（作業が送れない終わり方をしたときと同じ形。作業場所を移している間・書き直している間に
   * 終えた、落ちたときに残る。預かりのままでは、起動したときの確かめに出ず、次に自分で送るまで送る所もない）
   */
  | { type: "park_now" }
  /** 作業場所を移してから送る予約（決まりは reservationEvents.ts）: 送信待ちの後ろに置く */
  | { type: "reserve"; item: ReservedRow }
  /** ［移って始める］［やり直す］［送る］（change: 直した移す先・変更を持っていくか。confirmed: 前の指示が移った先で動くことを確かめた） */
  | { type: "reserved_start"; id: string; change?: Partial<Pick<MoveReservation, "to" | "from" | "carry">>; confirmed: boolean }
  /** ［やめる］［送らずに外す］（leave: ［片付けずに外す］で会話に残す文） */
  | { type: "reserved_cancel"; id: string; leave?: string }
  /** 用意の進み（段階・作りかけの情報）・会話を写し始めた・移り終えた（DB には、移すのと同じトランザクションでもう書いてある）・用意が終わった */
  | { type: "reserved_progress"; id: string; patch: Partial<Pick<MoveReservation, "stage" | "work" | "to" | "renamed">> }
  | { type: "reserved_locked" }
  | { type: "reserved_moved"; id: string }
  | { type: "reserved_ended"; id: string; end: ReservedEnd }
  /** 取りやめた予約の作りかけを片付けた（error: 片付けられなかった理由。待つ理由を back に戻して残す） */
  /** notice = 依頼が古くなって外すときの、会話に残す文（取りやめたのなら null） */
  | { type: "reserved_cleaned"; id: string; error: string | null; back: ReservationWait; notice: string | null }
  | { type: "reserved_stale"; id: string; notice: string }
  /** 送る準備をしていた予約の行: 送らずに残す・チャットの場所が移す先と違う・依頼が古い */
  /** 移り終えた予約を、いまの信頼の答えで見直す（信頼に変わったら送る・答えを待たない理由に変わったら理由を出して止める） */
  | { type: "reserved_trust" }
  | { type: "reserved_unsent"; error: string | null }
  | { type: "reserved_misplaced"; error: string; fix: MoveReservation["fix"]; before: StatusBefore }
  | { type: "reserved_dropped"; notice: string }
  /** 門を変える（起動したときの確かめ・止まったあとの再開の段取り） */
  | { type: "gates"; patch: Partial<Gates> }
  /** 止めておくかだけを変える（AI の切り替えに失敗した・起動したときの確かめに「止めておく」と答えた） */
  | { type: "set_paused"; paused: boolean };

/** 送るの答え（sent = すぐ送った、held = 預かった、queued = 送信待ちに入れた、pending = いまの作業に足すところ。殻が足した結果で told / held にする） */
export type SendReply = "sent" | "held" | "queued" | "pending";

/** 命令（殻の Runner が実行する） */
export type Effect =
  /** 作業を動かす（指示の文を組み、発言を記録して動かす。from: 失敗したときに理由を残す先） */
  | {
      do: "start_turn";
      turn: TurnKind;
      item: QueuedMessage | null;
      trigger?: CompactTrigger;
      text?: string;
      from: "user" | "queue" | "held";
      /** 送信待ちに入れずに新しく送った指示（送る直前の照らし合わせで止まったら 409 で断る。省いたもの = 送信待ちから出した行は、外して知らせを残す） */
      fresh?: true;
      /** 続きとして引き継ぐ一続きの作業（省けば新しく始める） */
      chain?: WorkChain;
    }
  /** いまの作業に行を足す（結果は tell_result で戻す） */
  | { do: "tell"; turnId: string; item: QueuedMessage }
  /** 作業中に手で頼んだ圧縮の圧縮前指示を、いまの作業に足す（結果は pre_compact_told で戻す） */
  | { do: "tell_pre_compact"; text: string }
  | { do: "abort_turn" }
  /** コンテキストを消去する（セッションを外して区切りを残す） */
  | { do: "clear_session" }
  /** 書き直しの持ち時間の待ち（on: 数え直す） */
  | { do: "edit_timer"; lane: Lane; on: boolean }
  | { do: "record"; kind: "notice" | "error"; message: string; leftover?: true }
  | { do: "reply"; result: SendReply; id: string | null }
  /** 人が送信待ちから消した（remove・clear）、照らし合わせの印のある行（印を登録した機能に知らせる） */
  | { do: "queue_removed"; items: QueuedMessage[] }
  | { do: "reject"; status: 400 | 404 | 409; message: string }
  | { do: "refresh_usage" }
  /** 再開の条件を見張る（つながったか・時計。満たしたら online / clock を渡す） */
  | { do: "watch"; what: WatchedWait["kind"] }
  /** 再開するかを聞く（承認のカードと同じ回答待ち。答えは answer_recovery）・聞くのを取り下げる */
  | { do: "ask_recovery"; reason: RecoveryGate["reason"]; title: string; description: string; input: Record<string, unknown> }
  | { do: "withdraw_ask" }
  /** プロジェクトの信頼の答えを待つ（承認のカードと同じ回答待ちにする。このチャットで聞いていれば聞き直さない。答えたら殻が送信待ちの次を送る） */
  | { do: "ask_trust"; message: string }
  /** 再開の指示を送る（送り終えたら recovery_resumed。chain: 止まった作業の一続きの作業 = 再開した作業が引き継ぐ） */
  | { do: "resume_recovery"; reason: RecoveryGate["reason"]; agents: StoppedAgent[]; chain: WorkChain | null }
  /** チャットの AI の使い切った枠の戻る時刻を調べる（答えは limit_found） */
  | { do: "lookup_limit" }
  /** 起動したときの再開の確かめの印（chats.resume_pending）を変える */
  | { do: "resume_pending"; value: boolean }
  /** 残っている失敗を確認したにする（chats.failure_handling。起動したときの再開の確かめで、途中で切れた作業を止めておくとき） */
  | { do: "acknowledge_failure" }
  /** 作業の終わりにすることを行う（済んだら settled で続ける） */
  | { do: "run_turn_end_tasks" }
  /** 作業の終わりにすることの予約を消す（notice: 移さなかったお知らせを残す） */
  | { do: "drop_turn_end_tasks"; notice: boolean }
  /** 予約した作業場所を用意して移る（済んだら reserved_ended）・途中で止める・取りやめた予約の作りかけを片付ける（済んだら reserved_cleaned） */
  | { do: "run_reserved"; item: ReservedRow }
  | { do: "abort_reserved" }
  | { do: "clean_reserved"; item: ReservedRow; back: ReservationWait; notice: string | null }
  /** 用意に失敗した（チャットを失敗にして知らせる）・その印を付ける前に戻す */
  | { do: "reserved_failed"; message: string }
  | { do: "restore_status"; before: StatusBefore; error: string | null }
  /** 予約がなくなった（殻は、行を消すのと同じトランザクションで、印を登録した機能に戻させる） */
  | { do: "reserved_gone"; gone: ReservedGone };

/** step の答え */
export interface Step {
  state: ChatRunState;
  effects: Effect[];
}
