// 頼むボタンの［作業場所］の枠に添える知らせの計算: 始められない理由・選んだ場所で気をつけること・変更を持っていくか
import type { Chat } from "@shared/chat/types";
import { providerCan } from "@shared/ai/providers";
import { fileNames } from "@shared/foundation/fileNames";
import type { StartPlace } from "@shared/tasks/startDraft";
import type { WorkplaceMoveCheck } from "@shared/workplaceMove/types";
import { movedConversationNote } from "@shared/workplaceMove/workplaceMoves";
import type { BusyPlaces } from "@/features/chat/ui";
import { CARRY_LATER_NOTE, carryLabel, changesLeftNotes, leftNotes, movesLater, neighborNotes, RESERVED_WORKTREE, submoduleNotes } from "@/features/workplaceMove/ui";

/** 移す前の確かめ（元の場所の変更・動いているもの）を読んだ様子 */
export interface MoveCheckRead {
  data: WorkplaceMoveCheck | undefined;
  loading: boolean;
  error: Error | undefined;
}

export interface PlaceNoticeInput {
  place: StartPlace;
  /** 始める作業場所（本体なら null、これから作るワークツリーなら undefined） */
  path: string | null | undefined;
  /** 頼むチャット（新しいチャットなら null） */
  chat: Pick<Chat, "id" | "worktree_path" | "provider" | "status"> | null;
  busy: BusyPlaces;
  check: MoveCheckRead;
}

/** 「コミットしていない変更も持っていく」のチェック（disabled = 持っていけない） */
export interface CarryChoice {
  label: string;
  disabled: boolean;
  notes: string[];
}

export interface PlaceNotice {
  /** 始められない理由（始められれば null） */
  blocked: string | null;
  /** 移す前の確かめを読んでいる（変更に気づかずに始めないよう、読み終わるまで始めさせない） */
  waiting: boolean;
  /** 選んだ場所で気をつけること */
  notes: string[];
  /** 変更を持っていくか（選ぶものがなければ null） */
  carry: CarryChoice | null;
}

export const NO_PLACE_NOTICE: PlaceNotice = { blocked: null, waiting: false, notes: [], carry: null };

/** いまあるチャットを、選んだ作業場所へ移してから頼むか */
export const movesChat = (place: StartPlace, chat: unknown): boolean => chat !== null && place !== "current";

/** 始める場所で、ほかのチャットも作業中のときの注意（設定が「このまま送る」なら出さない） */
function busyNotes({ path, chat, busy }: PlaceNoticeInput): string[] {
  const names = path === undefined || busy.action === "here" ? [] : busy.namesAt(path, chat?.id);
  return names.length > 0 ? [`この作業場所では、${names.join("・")}も作業中です。同じファイルを書き換えると、作業がぶつかることがあります。`] : [];
}

/** 新しいワークツリーへ移すときに、変更を持っていくか（変更がなく、移るまでに増えもしなければ null） */
function carryOf(check: WorkplaceMoveCheck, chat: NonNullable<PlaceNoticeInput["chat"]>, busy: BusyPlaces): CarryChoice | null {
  const later = movesLater(chat);
  if (check.missing) return { label: carryLabel(later), disabled: true, notes: [] };
  if (check.changes.length === 0 && !later) return null;
  const now = check.changes.length > 0 ? [`いま ${check.changes.length} ファイル: ${fileNames(check.changes)}`] : [];
  return { label: carryLabel(later), disabled: false, notes: [...now, later ? CARRY_LATER_NOTE : "持っていくと元の場所からは消えます。", ...neighborNotes(busy.namesAt(chat.worktree_path, chat.id))] };
}

/** ［作業場所］の枠の知らせ。元の場所の確かめ（check）は、いまあるチャットを移すときだけ使う。読めなければ文を出して始めさせる（移せるかは、予約するときにコアが見る） */
export function placeNoticeOf(input: PlaceNoticeInput): PlaceNotice {
  const { place, path, chat, busy, check } = input;
  const notes = busyNotes(input);
  if (chat === null || !movesChat(place, chat)) return { ...NO_PLACE_NOTICE, notes };
  if (check.data === undefined) {
    const failed = check.error && !check.loading ? [`元の作業場所の変更と、動いているものを確かめられませんでした（${check.error.message}）。`] : [];
    return { ...NO_PLACE_NOTICE, waiting: failed.length === 0, notes: [...notes, ...failed] };
  }
  const { data } = check;
  const reserved = typeof path === "string" && data.reserved.includes(path) ? RESERVED_WORKTREE : null;
  return {
    blocked: data.blocked ?? reserved,
    waiting: check.loading,
    notes: [
      ...notes,
      ...leftNotes(data),
      ...(place === "new_worktree" ? [] : changesLeftNotes(data)),
      ...submoduleNotes(data),
      ...(providerCan(chat.provider, "workplace_resume") ? [] : [`${movedConversationNote(chat.provider)}。`]),
    ],
    carry: place === "new_worktree" ? carryOf(data, chat, busy) : null,
  };
}
