// 作業場所を移してから送る予約（送信待ちの行の move）の形と見分け。予約は送信待ちの 1 行なので、並べ替え・線・保存は送信待ちの仕組みのまま効く。
// いつ動くか（段階と待つ理由の移り変わり）はコアの machine/reservation.ts が決め、画面とスマホはここの形を読むだけ
import { WORKPLACE_HELD_NOTE } from "@shared/foundation/workplaceHold";
import { worktreeBaseLabel, type WorktreeBase, type WorktreeStart } from "@shared/foundation/worktreeBase";
import type { ChatStatus, FailureHandling, QueuedMessage } from "./types";

/** 予約の段階: 順番を待つ / 用意している（用意に入った時点で付ける）/ ワークツリーの用意が済んだ / 移り終えて、頼む文をまだ送っていない */
export const RESERVATION_STAGES = ["waiting", "making", "made", "moved"] as const;
export type ReservationStage = (typeof RESERVATION_STAGES)[number];

/**
 * 予約が自分の理由で待っているとき: 前の作業が途中で止まった / 用意に失敗した / アプリを起動し直した / 移ったが送れなかった / 取りやめている途中。
 * ほかから分かる理由（送信待ちが止まっている・AI の引き継ぎ・信頼の答え待ち）は QueueWaitReason から求め、ここには持たない（2 か所に持つと食い違う）
 */
export const RESERVATION_WAITS = ["stopped", "failed", "restarted", "unsent", "cancelling"] as const;
export type ReservationWait = (typeof RESERVATION_WAITS)[number];

/** ［やり直す］で直せるもの: ブランチの名前と元 / 変更を持っていくか / 移す先 */
export const RESERVATION_FIXES = ["name", "carry", "target"] as const;
export type ReservationFix = (typeof RESERVATION_FIXES)[number];

/** 移す先（new = 新しいワークツリー・existing = いまあるワークツリー・main = 本体） */
export interface ReservedPlace {
  kind: "new" | "existing" | "main";
  /** 新しく作るブランチ（いまあるワークツリーなら、そのブランチ。本体・分からなければ null） */
  branch: string | null;
  /** 新しいブランチの元に選んだもの（選んでいなければ null = 用意するときの作業場所のブランチ） */
  base: WorktreeBase | null;
  /** 予約したときの元のコミット（元がリモートのブランチのときだけ。移すときに元が消えていたら、ここから作る） */
  base_sha?: string;
  /** 移す先の作業フォルダ（chats.worktree_path になる。本体なら null） */
  path: string | null;
  /** 呼び名（「本体」「ワークツリー（feat/x）」「新しいワークツリー（feat/x、元: main）」） */
  label: string;
}

/** 失敗の印を付ける前の、チャットの様子（［やり直す］［やめる］で戻す） */
export interface StatusBefore {
  status: ChatStatus;
  error: string | null;
  failure_handling: FailureHandling | null;
}

export interface MoveReservation {
  to: ReservedPlace;
  /** 予約したとき・変更を持っていくかを選び直したときの作業場所（null = 本体）。待つ間に変わっていたら、変更は持っていかない */
  from: string | null;
  /** コミットしていない変更も持っていく */
  carry: boolean;
  /** 新しいチャットの初めの作業場所を用意している（移り終えるまで、このチャットでは何も始めない） */
  new_chat: boolean;
  /** 新しいチャットの画面から送ったもの（取りやめたら、文と選んだ内容をその画面へ戻す。titled = 送る前に名前を付けていた）。ほかから始めたものは null */
  from_draft: { titled: boolean } | null;
  /** 移すだけ（送る文がない） */
  move_only: boolean;
  stage: ReservationStage;
  wait: ReservationWait | null;
  /** 失敗した・送れなかった理由 */
  error: string | null;
  fix: ReservationFix | null;
  /** 作りかけの情報（登録した側だけが読む。まだ何も作っていなければ null） */
  work: Record<string, unknown> | null;
  before: StatusBefore | null;
  /** 失敗の印と一緒にチャットへ書いた理由（error は、そのあとの片付けの失敗などで変わる） */
  marked_error?: string;
  /** ［やめる］で作りかけを片付けられなかった（片付けずに外すことを選べる） */
  cleanup_failed?: boolean;
  /** 移った先が信頼されていない（答えを待たない理由）ので送らなかった。信頼に変わったら、この印のある予約だけを自動で送る */
  untrusted?: boolean;
  /** 準備（ノートなど）を待つ間に［移って始める］を押した。済んだら、一時停止・線・起動したときの確かめを見ずに、この予約だけを始める */
  start_pressed?: boolean;
  /** 用意を待つ間に、人がチャットの名前を変えた（取りやめて新しいチャットの画面へ戻すとき、その名前も戻す） */
  renamed?: boolean;
}

/** 予約するときに決めるもの（段階などは空で始まる） */
export type ReservedMove = Pick<MoveReservation, "to" | "from" | "carry" | "new_chat" | "move_only"> & Partial<Pick<MoveReservation, "from_draft">>;

export const newReservation = (move: ReservedMove): MoveReservation => ({ from_draft: null, ...move, stage: "waiting", wait: null, error: null, fix: null, work: null, before: null });

/** 新しいワークツリーの呼び名 */
export const newWorktreeLabel = (branch: string, base: WorktreeStart | null): string => `新しいワークツリー（${branch}${base ? `、元: ${worktreeBaseLabel(base)}` : ""}）`;

/** 予約を頼むときの移す先 */
export type ReserveTarget = { kind: "new"; branch: string; base: WorktreeBase | null } | { kind: "existing"; path: string } | { kind: "main" };

/** 予約を頼む本文（［やり直す］で直すときも同じ形） */
export interface ReserveMoveBody {
  to: ReserveTarget;
  /** コミットしていない変更も持っていく（新しいワークツリーのときだけ） */
  carry: boolean;
}

/** 予約を取りやめてしまう・消す・移すのを、いま断る理由: 作業中 / 作業場所の用意の途中 / 取りやめた予約の片付けの途中 / 作業場所（ワークツリー）の片付けの途中 */
const REFUSAL_REASONS = ["busy", "preparing", "cancelling", "held"] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];
export const REFUSAL_LABELS: Record<RefusalReason, string> = {
  busy: "作業場所を移す予約があり、チャットか子チャットが作業中です。終わってから（または中断してから）行ってください。",
  preparing: "作業場所を用意しています。用意が済むのを待つか、チャットの［やめる］を押してから行ってください。",
  cancelling: "作業場所を移す予約を取りやめています。片付けが済むのを待ってから行ってください。",
  held: `${WORKPLACE_HELD_NOTE}。`,
};
export interface ReservationRefusal {
  chat_id: number;
  reason: RefusalReason;
}

/** 予約の行 */
export type ReservedRow = QueuedMessage & { move: MoveReservation };

export function isMoveRow(m: QueuedMessage): m is ReservedRow {
  return m.move !== undefined;
}

/** 列の中の予約（1 つのチャットに 1 件だけ。なければ null） */
export function reservedRowOf(later: readonly QueuedMessage[]): ReservedRow | null {
  return later.find(isMoveRow) ?? null;
}

/**
 * 先頭に固定する予約か: 用意に入ったものと、新しいチャットの初めの場所。ほかの指示が先に入ると、頼む文を追い越し、
 * 用意に失敗したあとは送られずに残る（新しいチャットでは、用意の済んでいない本体で動く）
 */
export function isPinnedRow(m: QueuedMessage | undefined): m is ReservedRow {
  return m !== undefined && isMoveRow(m) && isPinnedMove(m.move);
}

export const isPinnedMove = (move: MoveReservation): boolean => move.stage !== "waiting" || move.new_chat;

/** 新しいチャットの初めの作業場所へ、まだ移り終えていないか（この間は、チャットの場所がまだ本体のまま） */
export function isUnplaced(later: readonly QueuedMessage[]): boolean {
  const row = reservedRowOf(later);
  return row !== null && row.move.new_chat && row.move.stage !== "moved";
}

/** 一時停止・線・起動したときの確かめを見ずに進む予約か: 移り終えたもの・準備を待つ間に［移って始める］を押したもの（ahead = 前に並ぶ指示の数。前に指示があれば、それと一緒に止まる） */
export const skipsHold = ({ stage, wait, start_pressed }: Pick<MoveReservation, "stage" | "wait" | "start_pressed">, ahead: number): boolean => ahead === 0 && wait === null && (stage === "moved" || start_pressed === true);

/** 準備を待つ間に押した［移って始める］を取り消す（押したあとで送信待ちを止めたとき。残すと、止めたのに予約が始まる）。押した予約がなければ同じ並び */
export const unpressStart = (later: QueuedMessage[]): QueuedMessage[] =>
  later.some((m) => m.move?.start_pressed) ? later.map((m) => (m.move?.start_pressed ? { ...m, move: { ...m.move, start_pressed: false } } : m)) : later;

/** 作業場所を用意している途中か（人の答えを待っている・取りやめている途中なら含めない） */
export const isMakingMove = ({ stage, wait }: Pick<MoveReservation, "stage" | "wait">): boolean => wait === null && (stage === "making" || stage === "made");

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const oneOf = (list: readonly unknown[], v: unknown) => list.includes(v);

/** 保存した予約の形が読めるか（読めない形のまま動かすと、違う場所へ移しうる） */
function isReadable(move: unknown): move is MoveReservation {
  if (!isRecord(move) || !isRecord(move.to)) return false;
  const { to } = move;
  const place = oneOf(["new", "existing", "main"], to.kind) && (to.kind === "main" || typeof to.path === "string") && (to.kind !== "new" || typeof to.branch === "string");
  return place && oneOf(RESERVATION_STAGES, move.stage) && (move.wait === null || oneOf(RESERVATION_WAITS, move.wait));
}

const isBefore = (v: unknown): v is StatusBefore => isRecord(v) && typeof v.status === "string";

/**
 * 形の読めない予約: 移す先を分からないことにして、失敗で止める。読める項目は残す
 * （捨てると、やめたときに作りかけを片付けず文も戻らない・始まる前の新しいチャットが本体で動く）
 */
function salvaged(saved: unknown): MoveReservation {
  const move = isRecord(saved) ? saved : {};
  const { from, carry, new_chat, from_draft, move_only, renamed, work, before, marked_error } = move;
  return {
    ...newReservation({
      to: { kind: "new", branch: null, base: null, path: null, label: "（読めません）" },
      from: typeof from === "string" ? from : null,
      carry: carry === true,
      // 移り終えていれば、もう初めの作業場所にいる
      new_chat: new_chat === true && move.stage !== "moved",
      move_only: move_only === true,
      from_draft: isRecord(from_draft) ? { titled: from_draft.titled === true } : null,
    }),
    work: isRecord(work) ? work : null,
    before: isBefore(before) ? before : null,
    ...(typeof marked_error === "string" ? { marked_error } : {}),
    ...(renamed === true ? { renamed } : {}),
    wait: "failed",
    error: "予約の内容を読めませんでした。移す先を選び直すか、やめてください",
    fix: "name",
  };
}

/** 保存した行の予約を、読める形にする（読めればそのまま） */
export const readableRow = (row: ReservedRow): ReservedRow => (isReadable(row.move) ? row : { ...row, move: salvaged(row.move) });

/** 移す先の分からない予約か（移す先を選び直さずに進めると、本体へ移って頼む文を送ってしまう） */
export const isUnreadableMove = ({ to }: Pick<MoveReservation, "to">): boolean => to.kind === "new" && to.path === null;

/**
 * 保存した箱を読み戻すときの予約の形: 起動しただけでは動かさず、人が答えるまで待つ。段階と work は残す（作りかけを、答えたときに片付けるため）。
 * 移り終えていたものは「移ったが、まだ送っていない」、失敗したものは失敗のまま。取りやめている途中だったものは、片付けられなかったのと同じに残す
 * （起動し直しただけの予約と同じにすると、確かめの「送る」で、やめたはずの文を送ってしまう）
 */
export function restoreRow(m: QueuedMessage): QueuedMessage {
  if (m.move === undefined) return m;
  if (!isReadable(m.move)) return { ...m, move: salvaged(m.move) };
  const { untrusted: _asked, start_pressed: _pressed, ...move } = m.move;
  const { stage, wait } = move;
  if (wait === "cancelling" && stage !== "moved") return { ...m, move: { ...move, wait: "failed", error: "取りやめている途中で、アプリが終了しました", cleanup_failed: true } };
  return { ...m, move: { ...move, wait: stage === "moved" ? "unsent" : wait === "failed" ? "failed" : "restarted" } };
}

/** 画面へ出す行（登録した側だけが読むものを落とす: 作りかけの情報と、照らし合わせの印の中身） */
export function publicRow(m: QueuedMessage): QueuedMessage {
  if (!m.move && !m.gate) return m;
  return { ...m, ...(m.gate ? { gate: { ...m.gate, payload: {} } } : {}), ...(m.move ? { move: { ...m.move, work: null } } : {}) };
}
