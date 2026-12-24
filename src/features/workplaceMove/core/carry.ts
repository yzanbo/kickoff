// 作業場所を移すときに持っていった変更が、ぶつかった・ステージが外れたとき: 区切りに残す記録と、直し終えるまで AI に添える知らせ
import type { ChatEventDataOf, WorkplaceCarry } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import { carryConflictNote } from "@shared/workplaceMove/carryNotes";
import { stageOnlyFiles } from "@/foundation/core/workplace/carry";
import { hashFiles, openCarryFiles, type CarryOutcome } from "@/foundation/core/workplace/carryApply";
import { untakenFiles } from "@/foundation/core/workplace/carryUntaken";
import { KICKOFF_NOTICE_HEAD } from "@/foundation/core/aiTools/lateAnswer";
import type { ChatStoreDeps } from "@/features/chat/core/index";

/** 退避の名前に入れるチャットの名前の長さ */
const TITLE_MAX = 40;

/** 退避の名前（履歴の一覧で、どのチャットの、どこへ移したときの控えか分かるように） */
export function carryLabel(chat: Pick<Chat, "id" | "title">, branch: string): string {
  const title = chat.title.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX);
  return `Kickoff の控え: チャット #${chat.id}${title ? `「${title}」` : ""}の変更（→ ${branch}）`;
}

/** 区切りに残す記録（そのまま入ったなら null）。backup = 控えのコミット */
export async function carryRecord(dir: string, outcome: CarryOutcome, backup: string): Promise<WorkplaceCarry | null> {
  // 調べられなくても、控えは残すので移すのは止めない
  const untaken = await untakenFiles(dir, { sha: backup }).catch((): string[] => []);
  if (outcome.kind === "clean" && untaken.length === 0) return null;
  const unstaged = outcome.kind === "unstaged" || (outcome.kind === "conflict" && outcome.unstaged);
  const stageOnly = unstaged ? await stageOnlyFiles(dir, { sha: backup }).catch((): string[] => []) : [];
  const left = { ...(untaken.length ? { untaken } : {}), ...(stageOnly.length ? { stage_only: stageOnly } : {}), backup };
  if (outcome.kind !== "conflict") return { unresolved: [], blocked: [], unstaged, ...left };
  return { unresolved: await hashFiles(dir, outcome.unresolved), blocked: await hashFiles(dir, outcome.blocked), unstaged, ...left };
}

/** 作業場所を移した区切り（記録の ID と中身） */
interface PlaceMove {
  id: number;
  data: Pick<ChatEventDataOf<"workplace_moved">, "from" | "to" | "reason" | "carry">;
}

/**
 * dir（いまの作業フォルダ）に持ってきた変更のうち、直すものがあり、そのあと dir で最後まで終わった作業がまだないもの。
 * 新しい区切りからさかのぼる: ほかの場所へ移って戻ったあとも伝え、ほかの場所で終わった作業は数えない。
 * finished = 最後まで終わった作業の記録の ID
 */
export function pendingCarryOf(moves: readonly PlaceMove[], finished: readonly number[], dir: string): WorkplaceCarry | null {
  let here = dir;
  let end = Infinity;
  for (const { id, data } of moves.toReversed()) {
    if (data.to.dir === here) {
      if (finished.some((done) => done > id && done < end)) return null;
      if (data.carry && data.carry.unresolved.length + data.carry.blocked.length > 0) return data.carry;
      // プロジェクトのフォルダの付け替えは、同じ作業場所のままパスだけが変わる
      if (data.reason === "folder_moved") here = data.from.dir;
    }
    end = id;
  }
  return null;
}

/** 先に直すことの知らせ（直すものがなければ null）。直ったかは、覚えずに作業フォルダを調べて決める */
export async function carryContext(store: Pick<ChatStoreDeps, "events">, chatId: number, dir: string): Promise<string | null> {
  const moves = store.events.workplaceMoves(chatId);
  const first = moves.find((m) => m.data.carry);
  if (!first) return null;
  const carry = pendingCarryOf(moves, store.events.finishedWorkIds(chatId, first.id), dir);
  if (!carry) return null;
  const open = await openCarryFiles(dir, carry);
  return open.unresolved.length + open.blocked.length > 0 ? `${KICKOFF_NOTICE_HEAD}\n${carryConflictNote(carry, open)}` : null;
}
