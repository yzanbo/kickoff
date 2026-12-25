// 頼むボタンのポップオーバーで選んだ内容（予約を取りやめたら、ポップオーバーへ戻す）と、タスクのチャットに入っている作業場所の予約
import type { ProviderId } from "@shared/settings/types";
import type { TaskBranchPrefixChoice } from "./branches";
import type { TaskPromptKind } from "./prompts";
import type { TaskChatOptionsPatch } from "./types";

/** 作業場所（新しいワークツリーへ・前に実装した（直しなら実行した）ワークツリーで・いまのまま（新しいチャットなら本体）） */
export const START_PLACES = ["new_worktree", "task_worktree", "current"] as const;
export type StartPlace = (typeof START_PLACES)[number];

/** 頼む先（チャットの ID か、新しいチャット） */
export type StartTarget = number | "new";

/**
 * ポップオーバーで選んだ内容（null = 既定のまま）。予約の印に入れておき、取りやめたら task_start_drafts に書く。
 * 送った文には「ステップを書いたら止まる」の文がもう足してあるので、欄の文はここに別に持つ
 */
export interface TaskStartDraft {
  /** 欄で直した頼む文 */
  text: string | null;
  /** 「ステップを書いたら止まる」のチェック */
  stop: boolean;
  target: StartTarget | null;
  place: StartPlace | null;
  /** 新しいブランチの名前（接頭辞と、その後ろ）と、選んだ元 */
  branch: { prefix: TaskBranchPrefixChoice; suffix: string } | null;
  base: string | null;
  /** コミットしていない変更も持っていく */
  carry: boolean;
  /** 新しいチャットで選んだ AI */
  provider: ProviderId | null;
  /** 選んだモデル・推論の深さなど */
  options: TaskChatOptionsPatch | null;
}

/** 頼むボタンごとの、戻した内容 */
export type TaskStartDrafts = Partial<Record<TaskPromptKind, TaskStartDraft>>;

/** タスクのチャットに入っている、作業場所を移す予約（「いまのまま」で頼むと、その後ろに並んで移った先で動く） */
export interface TaskChatMove {
  chat_id: number;
  /** 移す先の呼び名 */
  label: string;
  /** 移す先の作業フォルダ（本体なら null） */
  worktree_path: string | null;
}
