// 送るルートの本文・答えの形（新しいチャット・POST /api/chats/:chatId/messages・POST /api/chats/:chatId/queue・POST /api/chats/:chatId/queue/send・PUT /api/chats/:chatId/queue/editing）。
import type { ReserveMoveBody } from "./reservation";
import type { HandoffFrom, HandoffVia } from "./chatEvent";
import type { QueueState } from "./chatLive";
import type { QueueCommand } from "./queueCommand";
import type { Chat, FirstMessageBody, GitHubLink, MessageBody } from "./types";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import type { ProviderId } from "@shared/settings/types";

/**
 * 新しいチャットの最初の指示（POST /api/projects/:projectId/chats）。作業場所は、いまあるワークツリーのフォルダ（worktree_path）か、
 * 新しく作るワークツリーのブランチ名（new_worktree_branch）。どちらもなければ本体
 */
export interface NewChatBody extends FirstMessageBody {
  /** 送る前に付けた名前（あれば AI に名前を付けてもらわない） */
  title?: string;
  group_id?: number;
  worktree_path?: string;
  new_worktree_branch?: string;
  /** そのブランチの元（new_worktree_branch と一緒に。省けば、ブランチがあれば取り出し、なければ本体のいまのブランチから作る） */
  new_worktree_base?: WorktreeBase | null;
  /** 結び付ける GitHub の issue・PR（issue から始めた・レビューコメントで直すチャット） */
  github?: GitHubLink;
  /** 動かす AI（省けばプロジェクトの AI。作ったあとは変えない） */
  provider?: ProviderId;
  /** 作ったらすぐ（最初の作業の前に）直につなぐタスクの番号（タスクの「＋」で始めた新しいチャット。つなぐのは tasks） */
  task_number?: number;
  /** このチャットのコマンドのサンドボックス（ローカル Mac 専用。省けばアプリの既定） */
  sandbox_enabled?: boolean;
  /** このチャットの編集先の制限（ローカル Mac 専用。省けばアプリの既定） */
  edit_scope_enabled?: boolean;
  /** 送る前の下書きのキー（Mac の画面だけが添える。チャットができたら draft_sent で知らせ、いまその下書きのタブのあるウィンドウがチャットのタブに替える） */
  draft_key?: string;
}

/** 続きを送る・止めずに伝える指示（POST /api/chats/:chatId/messages） */
export interface SendMessageBody extends MessageBody {
  /** 子チャットに親への依頼文を頼む発言（記録に印を付ける） */
  handoff_request?: boolean;
  /** その依頼文が書けたら、この渡し方で親チャットに渡す（handoff_request と一緒に付ける） */
  handoff_auto?: HandoffVia;
  /** 子チャットから渡した依頼（親チャットの発言。どの子チャットからか） */
  handoff_from?: HandoffFrom;
  /** 続きからの再開を頼むワークフロー（task_id）。stopped = 止まった作業のものをまとめて（どれかは、受けたときにコアが記録から選ぶ） */
  resume_workflows?: string[] | "stopped";
}

/** 送信待ちに送る指示（POST /api/chats/:chatId/messages の when: later）。hold なら、作業していなくても送らずに列の最後に足す */
export interface QueueMessageBody extends SendMessageBody {
  hold?: boolean;
}

/**
 * 送った結果の種類（POST /api/chats/:chatId/messages の result）: told = いまのやり取りに足した / queued = 待ちの列に入れた / sent = すぐ送った /
 * held = 圧縮前指示から圧縮が終わるまでなので預かった（圧縮が終わったら伝える。ChatLive の now）
 */
export interface TellResult {
  result: "told" | "queued" | "sent" | "held";
}

/**
 * 送る（POST /api/chats/:chatId/messages）。when: now = 止めずに伝える（作業していなければすぐ送る）/ later = 作業中なら送信待ちに入れる
 * （作業していなければすぐ送る。hold なら送らずに列の最後）。省けば作業中は 409（前からの送るルート。答えはチャット）
 */
export interface SendBody extends QueueMessageBody {
  when?: "now" | "later";
}

/** 送った結果（when を書いたとき）: sent = すぐ送った / told = いまの作業に足した / held = 預かった / queued = 送信待ちに入れた。そのあとのチャットと送信待ち */
export interface SendResult {
  result: TellResult["result"];
  chat: Chat;
  queue: QueueState;
}

/** 送信待ちを変える命令の列（POST /api/chats/:chatId/queue。全部通るか、1 つも変えない。答えはそのあとの送信待ち） */
export interface QueueCommandsBody {
  commands: QueueCommand[];
}

/** 送信待ちをすぐ送る（POST /api/chats/:chatId/queue/send。now = その 1 件 / all = まとめて 1 件にして（ids でその指示だけ）/ in_order = 1 件ずつ順に） */
export type QueueSendBody = { mode: "now"; ids: [string] } | { mode: "all"; ids?: string[] } | { mode: "in_order" };

/** 画面で書き直している行（PUT /api/chats/:chatId/queue/editing。丸ごと置き換え、空なら外す。lane を省けば送信待ち） */
export interface QueueEditingBody {
  lane?: "now" | "later";
  ids: string[];
}

/** 作業場所を移す予約を進める（POST /api/chats/:chatId/reservation/start）。id = 予約の行（古い画面から押したとき、別の予約に効かないように） */
export interface ReservationStartBody {
  id: string;
  /** 直した移す先（やり直すとき。省けば同じ内容） */
  fix?: ReserveMoveBody;
  /** 予約より前の指示を追い越すことを確かめた */
  confirmed?: boolean;
}

/** 予約をやめる（POST /api/chats/:chatId/reservation/cancel） */
export interface ReservationCancelBody {
  id: string;
  /** 作りかけを片付けられなかったとき、残したまま外す（［片付けずに外す］） */
  leave?: boolean;
}
