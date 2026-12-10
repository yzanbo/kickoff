// notes ⇄ tasks の登録先 noteTaskSources: ノートの一覧と開いたノートが、タスクの置き場（ノートのフォルダの中）について tasks に聞くもの
// （行の右のタスクの状態のバッジと、見つからないノートの探し直し。tasks は上の機能なので contributes.ts で 1 つだけ登録する。登録がなければどちらもしない）
import type { TaskState } from "@shared/chat/chatTask";
import type { NoteArea } from "@shared/notes/areas";
import type { NoteEntry } from "@shared/notes/types";
import { definePoint } from "@/foundation/ui/points";

/** 行に出すタスクの状態のバッジ（label を省けば状態の名前） */
export interface NoteTaskBadge {
  state: TaskState;
  label?: string;
}

/** そのプロジェクトのノートについて tasks に聞くもの */
export interface NoteTaskLookup {
  /** 行に出すバッジ（ノートのフォルダからの相対パス → バッジ。出さなければ null） */
  badgeOf(path: string): NoteTaskBadge | null;
  /** 見つからないノートのパスから、同じ番号のタスクのいまのフォルダの中の候補（先に当てる順。あるかは呼ぶ側が一覧で確かめる） */
  relocate(path: string): readonly string[];
}

export interface NoteTaskSource {
  /** roots は一覧のいちばん上のフォルダの名前（タスクの置き場がなければ読みに行かない）。中身が変わったときだけ新しい値を返す */
  useLookup(projectId: number, roots: readonly string[]): NoteTaskLookup;
}

export const noteTaskSources = definePoint<NoteTaskSource>("noteTaskSources", { key: () => "tasks" });

const NO_LOOKUP: NoteTaskLookup = { badgeOf: () => null, relocate: () => [] };
const NO_SOURCE: NoteTaskSource = { useLookup: () => NO_LOOKUP };

/** 登録された実装（登録は描く前に済んでいて、あとで変わらない。hook の名前にしない理由は files の filesGit.ts の filesGitImpl） */
const sourceImpl = (): NoteTaskSource => noteTaskSources.items()[0] ?? NO_SOURCE;

/** 何も聞かない欄の roots */
const NO_ROOTS: readonly string[] = [];

/** 一覧のいちばん上のフォルダの名前（useLookup の roots） */
const rootFoldersOf = (entries: readonly NoteEntry[] | undefined): string[] => (entries ?? []).filter((e) => e.dir && !e.path.includes("/")).map((e) => e.path);

/**
 * そのプロジェクトのノートについて tasks に聞くもの（ノートの欄の行のバッジ・リンク先と開いたノートの探し直し）。entries はその置き場の一覧
 * （いちばん上のフォルダの名前を渡す）。AI に見せないノートにはタスクの置き場がないので、何も聞かない
 */
export function useNoteTasks(projectId: number, area: NoteArea, entries: readonly NoteEntry[] | undefined): NoteTaskLookup {
  return sourceImpl().useLookup(projectId, area === "notes" ? rootFoldersOf(entries) : NO_ROOTS);
}
