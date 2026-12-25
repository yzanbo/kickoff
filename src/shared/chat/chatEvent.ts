// チャットの記録（chat_events の表）の形。型と定数のみ
import type { ApprovalDecision } from "./approvalTypes";
import type { ApprovalKind } from "@shared/ai/approvals";
import type { Attachment, ChatStatus } from "./types";
import type { ProviderId } from "@shared/settings/types";
import type { AgentEvent, TodoSnapshotItem } from "@shared/ai/turnEvents";
import type { WorkflowRunData } from "@shared/ai/workflowRun";
import type { VisualEventData } from "./visualEvent";

/** 利用者が手で ToDo のできなかった項目に付けた印: done = できたにする / hidden = 隠す / reverted = 戻す */
export const TODO_RESOLUTIONS = ["done", "hidden", "reverted"] as const;
export type TodoResolution = (typeof TODO_RESOLUTIONS)[number];

/** 作業の終わり方（作業中を除いた状態） */
export type TurnEndStatus = Exclude<ChatStatus, "running">;

/** 記録の中身（type ごとに形が決まる）。AI の実行が出す記録（AgentEvent）と、コアが作る記録の合併 */
export type ChatEventData =
  | Exclude<AgentEvent, { type: "notice" }>
  /**
   * お知らせ。restrictions_changed = チャットの制限変更や引き継ぎ（次の完了ターンまで AI へ 1 回知らせる目印）/
   * stopped_workflows = 作業の終わりとともに止まったワークフロー（task_id。記録の ID にすると、分岐で写したときに別の行を指す）/
   * leftover = 作業場所を移すのをやめて残ったもの（ワークツリー・変更）の場所。チャットごと消えるときは、画面のお知らせに出す
   */
  | { type: "notice"; message: string; restrictions_changed?: true; stopped_workflows?: string[]; leftover?: true }
  | VisualEventData
  /**
   * message_uuid: AI に渡した発言の ID（ファイルの控えを、この発言で始めた作業として探す目印）。
   * handover: この発言に添えて渡した、届いていなかったサブエージェントの報告（一覧の行のキー）。
   * pre_compact: 圧縮の前に送った圧縮前指示 / post_compact: 圧縮のあとに送った圧縮後指示（text は設定・プロジェクトの指示そのもの。AI には前置きを付けて送る）。
   * handoff_request: 子チャットに親への依頼文を頼んだ発言（画面は長い頼み方の文の代わりに 1 行で出す）。
   * handoff_auto: その依頼文が書けたら、この渡し方で親チャットに渡す（頼んだ作業が最後まで終わったとき。autoHandoffVia）。
   * handoff_from: 子チャットから親チャットに渡した依頼（親チャットの発言。どの子チャットからか）。
   * workplace_continuation: AI が作業場所を移す予約に書いた続きの指示（Kickoff が移したあとに送った）
   */
  | {
      type: "user";
      text: string;
      message_uuid: string;
      attachments?: Attachment[];
      handover?: string[];
      pre_compact?: true;
      post_compact?: true;
      handoff_request?: true;
      handoff_auto?: HandoffVia;
      handoff_from?: HandoffFrom;
      workplace_continuation?: true;
      resume_workflows?: string[];
    }
  | { type: "approval"; approval_id: string; kind: ApprovalKind; tool_name: string; title?: string }
  /**
   * 承認・質問への回答。kind: 何への回答か。AI からの質問に答えたとき（action が answer）は、選んだままの回答と「その他」に添えた添付も残す
   * （画面は自分の発言と同じ吹き出しで「質問への回答」として出す）。拒否したとき（action が deny）は、利用者が書いた理由と添付を残す
   * （画面は自分の発言と同じ吹き出しで「拒否の理由」として出す。理由を書かずに拒否した・中断で拒否になったときは message も attachments もない）
   */
  | { type: "approval_resolved"; approval_id: string; kind: ApprovalKind; action: Exclude<ApprovalDecision["action"], "answer" | "deny"> }
  | { type: "approval_resolved"; approval_id: string; kind: ApprovalKind; action: "deny"; message?: string; attachments?: Attachment[] }
  | {
      type: "approval_resolved";
      approval_id: string;
      kind: ApprovalKind;
      action: "answer";
      answers: Record<string, string | string[]>;
      attachments?: Record<string, Attachment[]>;
      /** 答えた選択肢の図（AskUserQuestion の preview。質問の文 → 図。図のある選択肢を選んだ質問だけ。画面の「質問への回答」で開いて見る） */
      previews?: Record<string, string>;
    }
  /**
   * 作業の終わり。session_id と message_id: その時点の会話の位置（ここから分岐するときに使う。分岐したチャットに写しても元の会話を指す。
   * 最後まで終わった作業だけに付け、message_id はメッセージの ID を返す AI だけ。ACP は session_id だけで、丸ごと写す起点に使う）。
   * network: 通信の切断で失敗した（そのとき動いていたサブエージェントも通信で止まった）。
   * usage_limit: 使用枠の上限で止まった（resets_at: 枠が戻る時刻。分からなければ null）
   */
  | {
      type: "result";
      status: TurnEndStatus;
      text?: string;
      session_id?: string;
      message_id?: string;
      network?: boolean;
      /** モデルを呼ばないコマンドの終わり（保留している文脈は届いていない） */
      local_command?: true;
      usage_limit?: { resets_at: string | null };
      /** チャット欄から /compact を直接送った圧縮だけの実行（通常ターンの完了と区別する） */
      compact?: true;
    }
  /** 失敗の知らせ。turn_end: 作業がこの失敗で終わった（結果の返らない失敗では、作業の終わりの記録 result が残らない） */
  | { type: "error"; message: string; turn_end?: true }
  /**
   * コンテキストを消去した（送信待ちのコンテキスト消去の行。チャットのセッションを外し、次の指示から新しい会話で始める。
   * これより前の作業の終わりからは、巻き戻し・子チャットで会話を引き継がない）
   */
  | { type: "context_cleared" }
  /**
   * 会話を記録で引き継いだ（巻き戻し・分岐・子チャットで、その時点の会話をそのまま写せなかったとき。新しい会話で始める）。
   * context: 新しい会話に渡す会話の記録の文。attachments: その長文の写し（チャットの添付の保存先。片付けは添付と同じ）。
   * from_chat_id: ほかのチャット（子チャットの親）の会話の記録なら、そのチャット（このチャットの記録にない会話なので、このチャットの記録で引き継ぐときに中身も渡す）。
   * through: 渡したのは、このチャットのこの記録まで（省けば、この印の前まで）。印より前に入った発言を渡していないときに書く。
   * 新しい会話で作業が最後まで終わるまで、送るたびに添える（store.events.pendingHandoff）
   */
  | { type: "transcript_handoff"; context: string; attachments?: Attachment[]; from_chat_id?: number; through?: number }
  /**
   * ほかのチャット（子チャットの親）の会話をそのまま写して始めた印（お知らせのあと・最初の発言の前に残す。画面には出さない）。
   * from_chat_id: 写した元のチャット / through: 写した時点（元のチャットの記録の ID）。このチャットの会話の頭にはその記録までの会話があるが、
   * このチャットの記録にはないので、記録で引き継ぐとき（巻き戻し・分岐・AI の切り替え・作業場所の移動）は元のチャットの記録もさかのぼって渡す
   * （chat の transcriptSegments）。最初の発言への巻き戻しも、引き継ぐ会話があるものとして記録で引き継ぐ。写すのに失敗したら、写すはずだった会話を記録で引き継ぐ
   */
  | { type: "conversation_copied"; from_chat_id: number; through: number }
  /** 同じチャットで担当 AI を替えた区切り。これより前の発言への巻き戻し・分岐は記録で引き継ぐ（ファイルは Kickoff の控えから戻せる）。 */
  | { type: "provider_switched"; from: ProviderId; to: ProviderId; handoff_attachments?: Attachment[]; queued_ids?: string[]; handoff_context?: string; handoff_status?: "ready" | "blocked" | "delivered" | "superseded" }
  /** 子チャットの答えを親チャットに渡した（子チャットの記録。turn_event_id: どの作業の終わりの答えか。via: 渡し方。parent_chat_id: 渡した先） */
  | { type: "handoff"; via: HandoffVia; parent_chat_id: number; turn_event_id: number }
  /**
   * 子チャットをこのチャットの下から外した・上の親チャットへ移した（元の親の記録）。anchor_event_id: その子チャットを聞いた記録
   * （流れではその記録の下に出す。聞いた記録を持たなかった子は null）。to_chat_id: 移した先の親（親のないチャットにしたなら null）
   */
  | { type: "child_moved"; chat_id: number; title: string; anchor_event_id: number | null; to_chat_id: number | null }
  /**
   * 作業場所を移した区切り。from / to: 移す前と後の作業場所。reason: なぜ移ったか。
   * carried: コミットしていない変更を持っていった。backed_up: ワークツリーを片付けたとき、コミットしていない変更をワークツリーごとゴミ箱に入れた。
   * session_id / message_id: 移したあとの会話の起点（新しいセッションに写した、写せなければいまのセッションの、区切りの直前の最後まで終わった作業の終わり。
   * なければ省く）。起点を探すとき区切りを境目にし、区切りより前の時点への巻き戻し・分岐は記録で引き継ぐ（ファイルは Kickoff の控えから戻せる）。
   * 区切りより前へ巻き戻したら、起点と引き継ぎを外した写しを残した記録の後ろに置き直す（chat の continuation.ts の keptBoundaries）
   */
  | {
      type: "workplace_moved";
      from: WorkplaceRef;
      to: WorkplaceRef;
      reason: WorkplaceMoveReason;
      carried?: true;
      /** 持っていったファイル（元の作業フォルダからのパス） */
      carried_files?: string[];
      /** 持っていった変更がぶつかった・ステージが外れた（そのまま入ったなら付けない） */
      carry?: WorkplaceCarry;
      /** 変更を持っていく予約だったのに、持っていかなかった理由 */
      carry_skipped?: CarrySkipped;
      /** 元に選んだブランチ（名前）が消えていたので、予約したときのコミットから作った */
      base_gone?: string;
      /** 変更を持っていったとき、元の作業場所に残った、中の別のリポジトリ（サブモジュールなど） */
      submodules_left?: string[];
      /** 変更を持っていったとき、元の作業場所から外せず、両方にある新しいファイル */
      copies_left?: string[];
      backed_up?: true;
      /** 元の作業場所で動いている内蔵ターミナル（止めずに残した。予約で移したとき） */
      running?: string[];
      /** 移した先で作業中だったほかのチャットの数（予約で移したとき） */
      busy?: number;
      /** 先にこのチャットのワークツリーを片付けてから移した（AI の移す予約と片付けの予約が重なったとき） */
      after_finish?: true;
      session_id?: string;
      message_id?: string;
      /**
       * 作業場所を移しても会話を続けられない AI（表の workplace_resume がない）で、移したので新しい会話にしたときの、新しい会話に渡す会話の記録の文と、
       * その長文の写し（チャットの添付の保存先。片付けは添付と同じ）。新しい会話で作業が最後まで終わるまで、送るたびに添える
       */
      handoff_context?: string;
      handoff_attachments?: Attachment[];
    }
  /** ワークフロー 1 回の様子（始まった所に 1 行。動いている間はこの行を書き換える。途中で止まったことも status に書く） */
  | ({ type: "workflow" } & WorkflowRunData)
  /** ワークフローが終わった印（会話の終わった所に 1 行を出すため。中身は同じ task_id の workflow の行から引く。1 回のワークフローは 1 行） */
  | { type: "workflow_end"; task_id: string }
  /** Claude Code 以外の AI が知らせた ToDo の一覧の写し（コアが merge を重ね、直前と中身が変わったときだけ残す） */
  | { type: "todo_snapshot"; session_id: string; items: TodoSnapshotItem[]; explanation?: string }
  /** 利用者が手で付けた ToDo の印（できたにする・隠す・戻す）。session_id はできなかったになった会話（なければ null） */
  | { type: "todo_resolution"; session_id: string | null; item_id: string | null; content: string; resolution: TodoResolution };

/**
 * 作業場所（チャットの、ある時点の）。project_id: どのプロジェクトか / worktree_path: ワークツリーのフォルダ（本体なら null）/
 * branch: そのときのブランチ（分からなければ null）/ dir: 作業フォルダの絶対パス
 */
export interface WorkplaceRef {
  project_id: number;
  worktree_path: string | null;
  branch: string | null;
  dir: string;
}

/** 変更を持っていかなかった理由: moved = 予約したあとに作業場所が変わっていた / missing = 元の作業場所のフォルダがなくなっていた */
export type CarrySkipped = "moved" | "missing";

/** 持っていった変更のうち直すファイル（リポジトリの一番上からのパスと、移した直後の中身の印。ファイルがなければ null） */
interface CarriedFile {
  path: string;
  hash: string | null;
}

/**
 * 持っていった変更が、そのままでは入らなかったとき。unresolved: 移した先の中身とぶつかったファイル / blocked: 移した先に別の中身があり、入らなかった新しいファイル /
 * unstaged: ステージの状態が元どおりでない / untaken: 移した先のマージの決まり（.gitattributes）のために入らず、移した先の中身のままのファイル（なければ付けない） /
 * stage_only: ステージの状態を戻せず、ステージしたときだけの中身が入らなかったファイル（なければ付けない） / backup: 控えのコミットの番号
 */
export interface WorkplaceCarry {
  unresolved: CarriedFile[];
  blocked: CarriedFile[];
  unstaged: boolean;
  untaken?: string[];
  stage_only?: string[];
  backup: string;
}

/**
 * 作業場所が移った理由: 利用者が移した / AI が移した（操作ツール）/ ワークツリーを片付けて本体に戻った / 別のプロジェクトへ移した /
 * プロジェクトのフォルダを変えた
 */
const WORKPLACE_MOVE_REASONS = ["user", "ai", "worktree_finished", "project_moved", "folder_moved"] as const;
export type WorkplaceMoveReason = (typeof WORKPLACE_MOVE_REASONS)[number];

/** 子チャットから親チャットへの渡し方: 親の入力欄に入れる（送るのは自分で）/ 今すぐ送る（作業中ならいまの作業に伝える）/ 親の送信待ちの最後に足す */
export const HANDOFF_VIAS = ["composer", "send", "queue"] as const;
export type HandoffVia = (typeof HANDOFF_VIAS)[number];
/** 渡し方の名前（「親チャットに渡す ▾」のメニュー） */
export const HANDOFF_VIA_LABELS: Record<HandoffVia, string> = { composer: "親の入力欄に入れる", send: "今すぐ送る", queue: "送信待ちに入れる" };
/** 渡し方の短い名前（設定の切り替え・渡したことの印） */
export const HANDOFF_VIA_SHORT: Record<HandoffVia, string> = { composer: "入力欄", send: "今すぐ送る", queue: "送信待ち" };
/** 渡したことの印の渡し方（子チャットの作業の終わりの行の「渡しました · 入力欄へ · 5分前」） */
export const HANDOFF_VIA_MARKS: Record<HandoffVia, string> = { composer: "入力欄へ", send: "送信", queue: "送信待ちへ" };

/**
 * 発言に付ける印（送る・伝える・送信待ち・圧縮が終わるまでの預かりのどの道でも同じ形で通し、発言の記録 user に残す）:
 * handoff_request = 子チャットに親への依頼文を頼んだ発言（handoff_auto = 書けたら、その渡し方で親に渡す）/ handoff_from = 子チャットから親チャットに渡した依頼 /
 * resume_workflows = 続きからの再開を頼むワークフロー（task_id。再開に要る値は送る直前にコアが指示の後ろへ添え、記録には実際に頼んだものだけを残す）
 */
export interface MessageMarks {
  handoff_request?: true;
  handoff_auto?: HandoffVia;
  handoff_from?: HandoffFrom;
  workplace_continuation?: true;
  resume_workflows?: string[];
}

/** 親チャットでの出どころ（どの子チャットから渡した依頼か。名前は渡したときのもの） */
export interface HandoffFrom {
  chat_id: number;
  title: string;
}

export type ChatEventType = ChatEventData["type"];

/** union の形ごとに Omit する（ふつうの Omit は union の形を 1 つに混ぜてしまい、action などで絞り込めなくなる） */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** type の記録の中身（type を除いたもの。approval_resolved のように形が 2 つあるものは、その union） */
export type ChatEventDataOf<T extends ChatEventType> = DistributiveOmit<Extract<ChatEventData, { type: T }>, "type">;

/** 保存した記録の 1 件。type で中身（data）の形が決まる（if (e.type === "text") で e.data.text が読める） */
export type ChatEvent = {
  [T in ChatEventType]: { id: number; chat_id: number; type: T; data: ChatEventDataOf<T>; created_at: string };
}[ChatEventType];

/** type の記録（if で絞ったあとの形を引数・入れ物の型に書くとき） */
export type ChatEventOf<T extends ChatEventType> = Extract<ChatEvent, { type: T }>;
