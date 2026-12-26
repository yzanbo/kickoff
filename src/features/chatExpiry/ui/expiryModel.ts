// もうすぐ消えるチャットの画面の文と分け方（純粋）
import { CHAT_EXPIRY_DAYS } from "@shared/chat/expiry";
import type { ChatExpiryItem } from "@shared/chatExpiry/types";
import { baseName } from "@shared/foundation/path";
import type { PathNaming } from "@shared/foundation/pathNames";

/** あと何日か。0 日は、確かめて消す組なら答え待ち、確認なしの組なら次の片付け（1 時間ごと）で入る */
export function daysText({ kind, days_left }: Pick<ChatExpiryItem, "kind" | "days_left">): string {
  if (days_left > 0) return `あと ${days_left} 日`;
  return kind === "confirm" ? `${CHAT_EXPIRY_DAYS} 日たちました` : "まもなくゴミ箱に入ります";
}

/** 一緒に消える子チャット（いなければ null）。日付を別に数えているアーカイブ済みの子が混ざっていれば、それも書く */
export function childrenText({ descendant_ids, archived_descendants }: Pick<ChatExpiryItem, "descendant_ids" | "archived_descendants">): string | null {
  const count = descendant_ids.length;
  if (count === 0) return null;
  const archived = archived_descendants === 0 ? "" : archived_descendants === count ? "（アーカイブ済み）" : `（うち ${archived_descendants} 件はアーカイブ済み）`;
  return `子チャット ${count} 件${archived}も一緒に`;
}

/** どこのチャットか（プロジェクトがまだ分からなければ、その分は書かない） */
export function placeText(item: Pick<ChatExpiryItem, "note_path">, project: { name: string; archived_at: string | null } | undefined, naming: PathNaming): string {
  const owner = project ? `${project.name}${project.archived_at === null ? "" : "（アーカイブ済み）"}` : "";
  const note = item.note_path === null ? "" : `ノート: ${naming.title(item.note_path) ?? baseName(item.note_path).replace(/\.(md|html)$/i, "")}`;
  return [owner, note].filter(Boolean).join(" ・ ");
}

/** 確かめてから消す組（アーカイブしていないチャット）と、確認なしで消える組（アーカイブしたチャット） */
export const splitByKind = (items: readonly ChatExpiryItem[]) => ({
  confirm: items.filter((i) => i.kind === "confirm"),
  auto: items.filter((i) => i.kind === "auto"),
});

/** 30 日たって、確認を待っている組か（「削除する」とまとめての削除の相手） */
export const isWaiting = ({ kind, days_left }: Pick<ChatExpiryItem, "kind" | "days_left">): boolean => kind === "confirm" && days_left === 0;
