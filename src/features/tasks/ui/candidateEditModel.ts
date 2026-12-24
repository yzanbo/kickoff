// タスク候補の一覧の行で名前を書く（作る・名前を変える）ときの計算（純粋な関数）
import { baseName, isUnder, joinPath, parentPath, remapPrefix } from "@shared/foundation/path";
import { candidateItemName, safeTaskName } from "@shared/tasks/names";
import type { TaskBoard } from "@shared/tasks/types";
import type { InlineNameEnd } from "@/foundation/ui/kit/InlineName";
import type { RowRename } from "@/features/notes/ui";
import { allCandidates, movedCandidate, type BoardView, type CandidateFolderView } from "./boardModel";
import type { TaskScreen } from "./taskScreenModel";
import type { ListMenuTarget } from "./useTaskScreen";

/** 一覧の行の種類（candidate = 候補の .md・folder = 中のフォルダ） */
export type CandidateKind = "candidate" | "folder";

/** 名前を書いている行（path はタスク候補のフォルダからの相対） */
export interface CandidateEdit extends RowRename {
  /** 書き始めるたびに新しくする番号（同じ行を続けて書き直しても、前の欄と取り違えない） */
  id: number;
  projectId: number;
  kind: CandidateKind;
  /** 作ったときの入力か（.md を自動で開くのはこのときだけ） */
  created: boolean;
}

/** 名前の変更の結果（taken = 同じ名前で断られ、書き直しの入力が開いている・kept = 変えなかった・失敗した） */
export type RenameOutcome = { result: "renamed"; from: string; to: string } | { result: "taken" } | { result: "kept" };

/** その行のいまの名前（欄に入れておく文字。候補は .md を除く） */
export const candidateRowName = (kind: CandidateKind, path: string): string => (kind === "folder" ? baseName(path) : candidateItemName(path));

/** 書いた名前に変えたあとのパス（同じフォルダの中のまま。使える形にそろえて前と同じ・空なら null = 変えない） */
export function renamedCandidatePath(kind: CandidateKind, path: string, typed: string): string | null {
  const name = safeTaskName(typed);
  if (name === null || name === candidateRowName(kind, path)) return null;
  return joinPath(parentPath(path), kind === "folder" ? name : `${name}.md`);
}

/** 途中の名前の変更が済んだあと、頼まれていた操作を続けるか。続けるなら、頼まれたパス（null は直下）を変わった名前に読み替える */
export function afterPendingRename(outcome: RenameOutcome, path: string | null): { stop: true } | { stop: false; path: string | null } {
  if (outcome.result === "taken") return { stop: true };
  return { stop: false, path: path !== null && outcome.result === "renamed" ? remapPrefix(path, outcome.from, outcome.to) : path };
}

/** 名前を変えずに終えたとき、もう一度確かめる名前（同じ名前で断られて開き直した欄を、そのまま Enter で決めたとき。ほかは null = 終える。空にしたなら、元の名前のまま終える） */
export const retryName = ({ initial }: Pick<CandidateEdit, "initial">, end: InlineNameEnd, typed: string): string | null => (end === "commit" && typed !== "" ? (initial ?? null) : null);

/** 終えたら .md を資料のウィンドウで開くか（作ったときの候補を Enter で決めたときだけ。ほかの所を押したときに開くと、始めたばかりの次の操作の邪魔になる） */
export const opensDocument = ({ kind, created }: Pick<CandidateEdit, "kind" | "created">, end: InlineNameEnd): boolean => end === "commit" && created && kind === "candidate";

/**
 * 作った応答が届いたあとにすること（leave = 一覧に入れるだけ・show = 入れたフォルダを開く所まで・write = 見せて、名前を書き始める）。
 * 待つ間に画面を離れていたら画面を変えず、ほかの行の名前を書き始めていたら、その入力を止めない
 */
export function afterCreated({ here, writing }: { here: boolean; writing: boolean }): "leave" | "show" | "write" {
  if (!here) return "leave";
  return writing ? "show" : "write";
}

/** いま届いている一覧に、その行があるか（右クリックのメニューを開いている間に、AI などが名前を変えた・消したものを見分ける。一覧がまだなら、あるとみなす） */
export function isOnBoard(board: Pick<TaskBoard, "candidates" | "candidate_headings"> | undefined, kind: CandidateKind, path: string): boolean {
  if (!board) return true;
  return kind === "folder" ? board.candidate_headings.includes(path) : board.candidates.some((i) => i.path === path);
}

const hasFolder = (folders: readonly CandidateFolderView[], path: string): boolean => folders.some((f) => f.heading === path || (isUnder(path, f.heading) && hasFolder(f.folders, path)));

/**
 * 書いている行が、いまの画面に出ているか（一覧や検索の結果を待っている間は null = まだ決めない）。閉じたフォルダの中の行も、出ているとみなす
 * （中身は開いてから描くので、DOM で見ると、作った直後にないことになる）
 */
export function isEditShown({ kind, path }: Pick<CandidateEdit, "kind" | "path">, screen: TaskScreen, view: BoardView | null): boolean | null {
  if (screen === "tasks" || screen === "detail") return false;
  if (view === null) return null;
  if (view.candidates === null) return false;
  return kind === "folder" ? hasFolder(view.candidates.folders, path) : allCandidates(view.candidates).some((i) => i.path === path);
}

/** 開いている右クリックのメニューの対象を、名前を変えたあとのものにする（関係なければ null = 替えなくてよい） */
export function movedMenuTarget(target: ListMenuTarget, from: string, to: string): ListMenuTarget | null {
  if (target.kind === "folder") {
    const heading = remapPrefix(target.heading, from, to);
    return heading === target.heading ? null : { kind: "folder", heading };
  }
  if (target.kind !== "candidate") return null;
  const item = movedCandidate(target.item, from, to);
  return item === target.item ? null : { kind: "candidate", item };
}
