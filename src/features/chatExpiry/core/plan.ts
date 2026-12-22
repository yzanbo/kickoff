// 古いチャットを消す判定（純粋。DB も時計も読まない）。一覧に出す・確認を待つ・自動で消すを、すべてここの結果で決める
import { walkDown } from "@shared/foundation/tree";
import { daysBetween, localDateOf } from "@shared/foundation/localDate";
import { CHAT_EXPIRY_DAYS, CHAT_EXPIRY_NOTICE_DAYS } from "@shared/chat/expiry";
import type { ChatExpiryKind } from "@shared/chatExpiry/types";

/** 判定に使うチャットの項目（ゴミ箱のものは渡さない）。kept_from = 「あと 30 日残す」・戻した・固定を外した時刻 */
export interface ExpiryChat {
  id: number;
  parent_chat_id: number | null;
  active_at: string;
  archived_at: string | null;
  kept_from: string | null;
}

/** 一緒に数えて、一緒に消す組 */
export interface ExpiryUnit {
  rootId: number;
  /** 日を一緒に数えるチャット（root も） */
  memberIds: number[];
  /** 日は別の組として数えるが、root を消すと一緒に消える子孫 */
  alsoTrashedIds: number[];
  kind: ChatExpiryKind;
  /** 数え始めた日時（memberIds の中でいちばん新しいもの） */
  basis: string;
}

/** 確認なしで消える組の、7 日の数え（chat_expiry_notices の行） */
export interface ExpiryNotice {
  basis: string;
  seen_days: number;
  seen_on: string | null;
}

/** keep = まだ先 / listed = 一覧に出す / due = confirm なら確認を待つ、auto ならゴミ箱へ */
export type ExpiryState = { state: "keep" } | { state: "listed"; daysLeft: number } | { state: "due" };

const later = (a: string, b: string): string => (a > b ? a : b);

/** そのチャットを数え始める日時（形のそろった ISO 8601 なので、文字のまま比べる） */
const basisOf = (chat: ExpiryChat): string => later(chat.active_at, later(chat.archived_at ?? "", chat.kept_from ?? ""));

/**
 * チャットを組に分ける。親がアーカイブしていなければ、アーカイブした子から下は別の組にする（確認が要るのは、一覧に見えているほうだけなので）。
 * 親がアーカイブ済みなら子孫も全部で 1 組（確認が出ないので、親のせいで新しい子が早く消えないように、いちばん新しい日で数える）。
 * 1 つでもアーカイブしていないチャットを含む組は confirm（一覧に見えているチャットを、確認なしで消さない）
 */
export function expiryUnits(chats: readonly ExpiryChat[]): ExpiryUnit[] {
  const known = new Set(chats.map((c) => c.id));
  const children = new Map<number, ExpiryChat[]>();
  const roots: ExpiryChat[] = [];
  for (const chat of chats) {
    if (chat.parent_chat_id === null || !known.has(chat.parent_chat_id)) {
      roots.push(chat);
      continue;
    }
    const siblings = children.get(chat.parent_chat_id);
    if (siblings) siblings.push(chat);
    else children.set(chat.parent_chat_id, [chat]);
  }
  /** root から下（root も）。into が false を返したチャットから下は入れない */
  const below = (root: ExpiryChat, into: (chat: ExpiryChat) => boolean = () => true): ExpiryChat[] => {
    const found: ExpiryChat[] = [];
    const visit = (chat: ExpiryChat): void | false => {
      if (!into(chat)) return false;
      found.push(chat);
    };
    walkDown([root], (chat) => children.get(chat.id) ?? [], visit, { key: (chat) => chat.id });
    return found;
  };
  const unitOf = (root: ExpiryChat, members: readonly ExpiryChat[], alsoTrashedIds: number[] = []): ExpiryUnit => ({
    rootId: root.id,
    memberIds: members.map((c) => c.id),
    alsoTrashedIds,
    kind: members.every((c) => c.archived_at !== null) ? "auto" : "confirm",
    basis: members.map(basisOf).reduce(later),
  });
  return roots.flatMap((root) => {
    if (root.archived_at !== null) return [unitOf(root, below(root))];
    /** 最初にアーカイブした子（ここから下を切り離す） */
    const apart: ExpiryChat[] = [];
    const members = below(root, (chat) => {
      if (chat.archived_at === null) return true;
      apart.push(chat);
      return false;
    });
    const units = apart.map((child) => unitOf(child, below(child)));
    return [unitOf(root, members, units.flatMap((u) => u.memberIds)), ...units];
  });
}

/**
 * 組の状態。30 日までの残りは暦で数え、確認なしで消える組は、それに加えて「行が見えていた日」が 7 日たつまで消さない
 * （きょうの分は入れない: 7 日目が見えた次の日に消すので、まる 7 日出る）。notice は basis が変わっていれば使わない（数え直す）。
 * 日付を読めないときは keep（消さない側に倒す）
 */
export function expiryStateOf(unit: Pick<ExpiryUnit, "kind" | "basis">, notice: ExpiryNotice | null, today: string): ExpiryState {
  const calendarLeft = CHAT_EXPIRY_DAYS - daysBetween(localDateOf(new Date(unit.basis)), today);
  if (!(calendarLeft <= CHAT_EXPIRY_NOTICE_DAYS)) return { state: "keep" };
  const daysLeft = unit.kind === "confirm" ? calendarLeft : Math.max(calendarLeft, CHAT_EXPIRY_NOTICE_DAYS - seenBefore(unit.basis, notice, today));
  return daysLeft <= 0 ? { state: "due" } : { state: "listed", daysLeft };
}

/** きょうより前に、行が見えていた日の数 */
function seenBefore(basis: string, notice: ExpiryNotice | null, today: string): number {
  if (notice === null || notice.basis !== basis) return 0;
  return notice.seen_on !== null && notice.seen_on >= today ? notice.seen_days - 1 : notice.seen_days;
}
