// Kickoff のゴミ箱（消したものを 3 日だけ取っておき、元に戻せる）
import type { ProviderId } from "@shared/settings/types";

/**
 * ゴミ箱に入れたものの種類（file = ファイル・フォルダ（ノートも）/ chat = チャット（子チャット・会話記録・添付ごと）/ project = プロジェクト / session = 持ち主のいない会話記録 /
 * worktree = 消したワークツリー（フォルダと git の管理フォルダごと。戻すと元の場所へ戻す。前の形の件は控えの参照から作り直す）/
 * ai_hidden_note = AI に見せないノート・フォルダ（AI に読ませない別の置き場に入れる。一覧の印もこの種類）/
 * reset_commits = 履歴のリセットで外れたコミットの控え（戻すと、そのコミットを指すブランチを作り直す）/
 * branch = ブランチだけを消したときの控え（戻すと、ブランチだけを作り直す。フォルダのないワークツリーを片付けた件もこれ）
 */
export const TRASH_KINDS = ["file", "chat", "project", "session", "worktree", "ai_hidden_note", "reset_commits", "branch"] as const;
export type TrashKind = (typeof TRASH_KINDS)[number];
/** 種類の呼び名（AI の探すツールが行に添える。file のフォルダは「フォルダ」と呼ぶ。ai_hidden_note は AI に出さず、画面の印は notes が付ける） */
export const TRASH_KIND_LABELS: Record<TrashKind, string> = {
  file: "ファイル",
  chat: "チャット",
  project: "プロジェクト",
  session: "会話記録",
  worktree: "ワークツリー",
  ai_hidden_note: "AI に見せないノート",
  reset_commits: "外れたコミット",
  branch: "ブランチ",
};

/** ゴミ箱に入れてから本当に消すまでの日数（AI の rm も画面から消したものも同じ。画面・AI への「3 日」の文はここから作る） */
export const TRASH_KEEP_DAYS = 3;
export const TRASH_KEEP_MS = TRASH_KEEP_DAYS * 24 * 60 * 60 * 1000;

/** ファイル・フォルダ（会話記録も）の覚え書き */
export interface FileTrashDetails {
  /** ノートのフォルダからのパス（ノートと、一緒に入れたノートのチャット） */
  note?: string;
  /** 一緒に入れたもの（会話記録と同じ名前のフォルダなど）の元の場所（サービスが付ける。戻すときは元の場所へ戻す） */
  companions?: string[];
}

/** 会話記録をゴミ箱に入れた理由（switched = チャットが新しい会話に乗り換えた / unused = どのチャットも使わなくなった / picked = 利用者が一覧から選んだ） */
export const SESSION_TRASH_CAUSES = ["switched", "unused", "picked"] as const;
export type SessionTrashCause = (typeof SESSION_TRASH_CAUSES)[number];

/**
 * 会話記録を本当に消せなかった理由（referenced = AI の側で、ほかの会話が参照している / cli_missing = CLI がない / timeout = CLI が答えない /
 * unknown_answer = CLI の答えの意味が分からない / sibling_unreadable = もう片方の Kickoff が使っているか調べられない / cleanup_off = その AI の会話を消す仕組みがない）
 */
export const SESSION_KEPT_REASONS = ["referenced", "cli_missing", "timeout", "unknown_answer", "sibling_unreadable", "cleanup_off"] as const;
export type SessionKeptReason = (typeof SESSION_KEPT_REASONS)[number];
export const SESSION_KEPT_REASON_LABELS: Record<SessionKeptReason, string> = {
  referenced: "ほかの会話が参照しています",
  cli_missing: "AI の CLI が見つかりません",
  timeout: "AI の CLI が時間内に答えませんでした",
  unknown_answer: "AI の CLI の答えから、消えたか確かめられません",
  sibling_unreadable: "もう片方の Kickoff が使っているか確かめられません",
  cleanup_off: "この AI の会話の片付けは止めています",
};

/** 本当に消せなかった理由の全部（disk_missing = 中身を置いた外付けのディスクが見えない） */
export type TrashKeptReason = SessionKeptReason | "disk_missing";
export const TRASH_KEPT_REASON_LABELS: Record<TrashKeptReason, string> = { ...SESSION_KEPT_REASON_LABELS, disk_missing: "ディスクが見えません" };

/**
 * 会話記録の覚え書き。session_id・provider・cwd はその会話（前からの行にはない。cwd は、行を外して覚え（agent_sessions）に戻すときに使う作業フォルダ）
 */
export interface SessionTrashDetails extends FileTrashDetails {
  session_id?: string;
  provider?: ProviderId;
  cwd?: string;
  /** 会話記録は AI の置き場に置いたままか（true なら、本当に消すときに AI の正式な方法で消す。なければファイルをゴミ箱へ移してある） */
  in_place?: boolean;
  cause?: SessionTrashCause;
  /** 本当に消そうとして消せなかった理由と、最後に試した時刻（まだ試していなければない） */
  kept_reason?: SessionKeptReason;
  tried_at?: string;
}

/**
 * 置き場を種類の置き場から差し替えたものの覚え書き（サービスが付け、戻す・消すはそこを見る）。
 * place: 中身を置いたフォルダ（外付けのディスクの中の隠しフォルダなど。大きいフォルダをディスクをまたいで写して待たせないため）。null か無ければ種類の置き場
 */
export interface TrashPlaceDetails {
  place?: string | null;
  /** 本当に消そうとして消せなかった理由と、最後に試した時刻（まだ試していなければない） */
  kept_reason?: "disk_missing";
  tried_at?: string;
}

/**
 * 消したワークツリーの覚え書き（worktrees が書き、戻すときに読む）。has_folder の件はフォルダと git の管理フォルダ（companions の 1 つ目）ごと置き場にあり、
 * 戻すとそのまま元へ移す。has_folder の無い前の形の件は、控えの参照（ブランチの先・途中の変更）から作り直す
 */
export interface WorktreeTrashDetails extends TrashPlaceDetails {
  branch: string | null;
  /** 消したときのワークツリーの HEAD（ブランチの控えがないときに作り直す元） */
  head: string | null;
  has_branch_ref: boolean;
  has_changes_ref: boolean;
  /** フォルダごと置き場に入れた（前の形の件には無い） */
  has_folder?: boolean;
  /** 一緒に入れたもの（git の管理フォルダ）の元の場所（サービスが付ける） */
  companions?: string[];
}

/** リセットで外れたコミットの控えの覚え書き（git が書き、戻すときに読む） */
export interface ResetCommitsTrashDetails {
  /** リセットしたブランチ（ブランチから外れていたなら null。戻すときに作るブランチの名前の元） */
  branch: string | null;
  /** リセットする前の HEAD（控えの参照が指すコミット） */
  head: string;
}

/** 消したブランチの控えの覚え書き（worktrees が書き、戻すときに読む） */
export interface BranchTrashDetails {
  /** 消したブランチ（ブランチから外れたワークツリーの記録を片付けた件なら null。戻すときは新しい名前のブランチを作る） */
  branch: string | null;
  /** 控えに入れたコミット（控えの参照が指すもの） */
  tip: string;
}

/** プロジェクトの覚え書き（choices: ゴミ箱に入れるときに上の機能が聞いた選択。キーと値は聞いた機能が決め、本当に消すときにその機能が読む） */
export interface ProjectTrashDetails {
  choices?: Record<string, string>;
}

/** 種類ごとの覚え書き（店の中だけ。画面には出さない） */
export interface TrashDetailsByKind {
  file: FileTrashDetails;
  /** 一緒に入れたチャット（子チャットも） */
  chat: { chat_ids?: number[] };
  project: ProjectTrashDetails;
  session: SessionTrashDetails;
  worktree: WorktreeTrashDetails;
  ai_hidden_note: FileTrashDetails;
  reset_commits: ResetCommitsTrashDetails;
  branch: BranchTrashDetails;
}
export type TrashDetails = TrashDetailsByKind[TrashKind];

/** ゴミ箱に入れたもの（trash_items の表） */
export interface TrashItem {
  /** ID（置き場のフォルダ名。AI の kickoff-trash が付けたものもそのまま使う） */
  id: string;
  /** どのプロジェクトのゴミ箱に出すか（消したチャット・画面のプロジェクト。分からなければ null = どこにも出さない） */
  project_id: number | null;
  kind: TrashKind;
  /** 一覧に出す名前（ファイル名・チャットの名前・プロジェクトの名前） */
  label: string;
  /** 元の場所（ファイルの絶対パス。チャット・プロジェクトは null） */
  origin: string | null;
  is_dir: boolean;
  /** 大きさ（バイト。数え終わるまでは null） */
  size: number | null;
  /** チャットなら、ゴミ箱に入れたチャット（子チャットも一緒） */
  chat_id: number | null;
  /** AI が消したなら、そのチャット（利用者が画面から消したなら null） */
  by_chat_id: number | null;
  /** by_chat_id のチャットの名前（もうなければ null） */
  by_chat_title: string | null;
  trashed_at: string;
  /** 本当に消える時刻（trashed_at ＋ 3 日） */
  expires_at: string;
  /** 会話記録なら、入れた理由（ほかの種類・前からの行は null） */
  session_cause: SessionTrashCause | null;
  /** 本当に消そうとして消せなかった理由（消せずに残っている会話記録と、外付けのディスクのワークツリーだけ。なければ null） */
  kept_reason: TrashKeptReason | null;
  /** 完全に消すと一緒に消える、先に別の行でゴミ箱に入れた子孫のチャットの数（プロジェクトは、中のチャットごと消えると伝えるので 0） */
  nested_chats: number;
  /** プロジェクトを完全に消すと一緒に消える、先に別の行でゴミ箱に入れたものの名前（ほかの種類は空） */
  project_items: string[];
}

/** ゴミ箱に入れた結果（画面の「元に戻す」で使うゴミ箱の ID） */
export interface TrashedResult {
  trash_id: string;
}

/** 元に戻す本文（rename: 元の場所に同じ名前があれば、別の名前で戻す） */
export interface TrashRestoreBody {
  rename?: boolean;
}

/** 元に戻した結果（戻した場所。チャット・プロジェクトは null） */
export interface TrashRestoreResult {
  path: string | null;
  /** 元の場所に同じ名前があって、別の名前で戻したか（知らせの文を分ける。名前 label はフォルダの名前と違う種類もあるので、パスの終わりでは見分けない） */
  renamed: boolean;
  /** 戻した知らせに添える文（作り直したブランチの名前など。種類の持ち主が返す。なければ null） */
  note: string | null;
}

/** 3 日を待たずにまとめて完全に消す本文（POST /api/trash/purge。画面に出していたものの ID。もうないものは飛ばす） */
export interface TrashPurgeBody {
  ids: string[];
}

/** 完全に消した結果 */
export interface TrashPurgeResult {
  /** 消した数 */
  purged: number;
  /** 使われていると分かり、消さずにゴミ箱の行だけを外した数 */
  released: number;
  /** 消せずにゴミ箱に残したもの */
  kept: { id: string; label: string; reason: TrashKeptReason }[];
}

/** 元に戻せないとき（元の場所に同じ名前がある）の印。画面が「別の名前で戻す」を聞く */
export const TRASH_RESTORE_EXISTS = "trash_restore_exists";

/** どのチャットも使っていない会話記録（GET /api/orphan-sessions） */
export interface OrphanSession {
  session_id: string;
  provider: string;
  size: number;
  modified_at: string;
  /** 動かした作業フォルダ（分からなければ null） */
  cwd: string | null;
  /** 最初の自分の発言（頭の 200 文字。なければ null） */
  first_prompt: string | null;
  /** 作業フォルダを含むプロジェクト（ゴミ箱に入れたらそのプロジェクトの「ゴミ箱」に出る。なければ null） */
  project_id: number | null;
  /** Kickoff の 1 回だけの問い合わせ（チャットの名前付け・要約など。一時フォルダで動かしたもの）の記録か。いまは残さないが、前の版が残したもの */
  kickoff_ask: boolean;
}

/** 片付けられていない AI の会話（GET /api/session-cleanup。消す時刻を 1 日過ぎても残っているものと、1 日続いている困りごと） */
export interface SessionCleanupTroubles {
  /** AI と理由ごとの件数 */
  stuck: { provider: ProviderId; reason: SessionKeptReason; count: number }[];
  /** ゴミ箱に出さないもの（Kickoff が裏で使った一時の会話と、消した会話のサブエージェントの残り）の、AI ごとの件数 */
  background: { provider: ProviderId; count: number }[];
  /** もう片方の Kickoff の DB を続けて読めなくなった時刻（使っているか確かめられず、どの会話も片付けられない。読めていれば null） */
  sibling_since: string | null;
}

/** 選んだ会話記録をゴミ箱へ入れる（POST /api/orphan-sessions/trash） */
export interface OrphanSessionsTrashBody {
  session_ids: string[];
}
