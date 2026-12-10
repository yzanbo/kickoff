// notes ⇄ tasks の登録先 noteTaskBadges: ノートの一覧（ふつうのノートの木）の行の右に出す、タスクの状態のバッジ
// （tasks が、タスクのフォルダと受け箱の済・取消の候補に状態を渡す。tasks は上の機能なので contributes.ts で 1 つだけ登録する。登録がなければ何も出さない）
import type { TaskState } from "@shared/chat/chatTask";
import { definePoint } from "@/foundation/ui/points";

/** 行に出すタスクの状態のバッジ（label を省けば状態の名前） */
export interface NoteTaskBadge {
  state: TaskState;
  label?: string;
}

export interface NoteTaskBadgeSource {
  /**
   * そのプロジェクトのノートの行のバッジを引く関数（ノートのフォルダからの相対パス → バッジ。出さなければ null）。
   * roots は木のいちばん上のフォルダの名前（タスクの置き場がなければ読みに行かない）。出すものが変わったときだけ新しい関数を返す
   */
  useBadges(projectId: number, roots: readonly string[]): (path: string) => NoteTaskBadge | null;
}

export const noteTaskBadges = definePoint<NoteTaskBadgeSource>("noteTaskBadges", { key: () => "tasks" });

const noBadge = (): null => null;
const NO_SOURCE: NoteTaskBadgeSource = { useBadges: () => noBadge };

/** 登録された実装（登録は描く前に済んでいて、あとで変わらない。hook の名前にしない理由は files の filesGit.ts の filesGitImpl） */
const sourceImpl = (): NoteTaskBadgeSource => noteTaskBadges.items()[0] ?? NO_SOURCE;

/** ノートの木の行のバッジを引く関数（NoteSection が木へ渡す。AI に見せないノートの欄は roots を空にして出さない） */
export function useNoteTaskBadges(projectId: number, roots: readonly string[]): (path: string) => NoteTaskBadge | null {
  return sourceImpl().useBadges(projectId, roots);
}
