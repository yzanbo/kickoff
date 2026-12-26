// タスク候補（候補の .md・中のフォルダ）を作る・名前を変える操作（書きかけの確かめ・API・店への反映）。仮の名前で作り、名前は一覧の行で書いてもらう（useCandidateEdit）
import { baseName, joinPath, parentPath, pathTaken } from "@shared/foundation/path";
import { UNTITLED_FOLDER } from "@shared/notes/names";
import { candidateNotePath, UNTITLED_CANDIDATE } from "@shared/tasks/names";
import type { CandidateItem } from "@shared/tasks/types";
import { ApiError } from "@/foundation/ui/api/http";
import { prepareLeave } from "@/foundation/ui/document/prepareLeave";
import { alert, reportFailure } from "@/foundation/ui/kit/ask";
import { askToRecreateFolder, noteDocKey } from "@/features/notes/ui";
import { tasksApi } from "./api";
import { candidateRowName, type CandidateKind } from "./candidateEditModel";
import { forgetCandidateFolds } from "./list/candidateFoldFollow";
import { currentTaskBoard, followCandidateMove, putCandidateFolder, putCandidateItem, reloadTaskBoard } from "./stores";

/** heading のフォルダ（null は直下）に、番号を付けた仮の名前で作って一覧に入れる。作ったもののパスを返す（失敗はお知らせで出して null。元のフォルダが消えていて、新しく作るのをやめたときも null） */
export async function createCandidate(projectId: number, kind: CandidateKind, heading: string | null): Promise<string | null> {
  const params = { projectId };
  try {
    if (kind === "folder") {
      const made = await askToRecreateFolder((create_folder) => tasksApi("POST /api/projects/:projectId/candidate-folders", { params, body: { heading: joinPath(heading, UNTITLED_FOLDER), numbered: true, create_folder } }));
      if (!made) return null;
      forgetCandidateFolds(projectId, made.heading);
      putCandidateFolder(projectId, made.heading);
      return made.heading;
    }
    const item = await askToRecreateFolder((create_folder) => tasksApi("POST /api/projects/:projectId/candidates", { params, body: { title: UNTITLED_CANDIDATE, heading, numbered: true, create_folder } }));
    if (!item) return null;
    putCandidateItem(projectId, item);
    return item.path;
  } catch (e) {
    void reportFailure(kind === "folder" ? "フォルダを作れませんでした" : "タスク候補を作れませんでした")(e);
    return null;
  }
}

const TAKEN_TITLE = "同じ名前があります";
const RENAME_FAILED_TITLE = "名前を変更できませんでした";

/** 一覧に同じ名前があるか */
function isTaken(projectId: number, from: string, to: string): boolean {
  const board = currentTaskBoard(projectId);
  return board !== undefined && pathTaken([...board.candidates, ...board.candidate_headings.map((path) => ({ path }))], to, from);
}

/** 同じ名前があることを知らせ、読み終える（お知らせを閉じる）まで待つ */
async function reportTaken(kind: CandidateKind, to: string): Promise<"taken"> {
  const parent = parentPath(to);
  await alert(TAKEN_TITLE, `${parent === null ? "" : `「${baseName(parent)}」に`}「${candidateRowName(kind, to)}」がもうあります。別の名前にしてください。`);
  return "taken";
}

/** 名前を変えて、変えたあとのパスと、候補ならその行を返す（コアが使える形にそろえるので、書いた名前とは違うことがある） */
async function requestRename(projectId: number, kind: CandidateKind, from: string, to: string): Promise<{ path: string; item: CandidateItem | null }> {
  const params = { projectId };
  const name = candidateRowName(kind, to);
  if (kind === "folder") return { path: (await tasksApi("PATCH /api/projects/:projectId/candidate-folders", { params, body: { heading: from, name } })).heading, item: null };
  const item = await tasksApi("POST /api/projects/:projectId/candidates/move", { params, body: { path: from, title: name } });
  return { path: item.path, item };
}

/**
 * 候補・フォルダの名前を from から to へ変え、一覧とフォルダの開閉の覚えを直す。変えたあとのパスを返す。同じ名前があれば知らせて "taken"（書き直してもらう）、
 * 書きかけの確かめでやめた・失敗した（お知らせを出す）なら null。開いているノートの書きかけは、ほかのウィンドウのものも先に聞く（タスクの名前の変更 renameTask と同じ順番）
 */
export async function renameCandidate(projectId: number, kind: CandidateKind, from: string, to: string): Promise<{ path: string } | "taken" | null> {
  // 書きかけを聞く前に確かめる（「保存しない」と答えたあとで断られると、書きかけだけが消えるため）
  if (isTaken(projectId, from, to)) return reportTaken(kind, to);
  const key = noteDocKey(projectId, "notes", candidateNotePath(from));
  try {
    const leave = await prepareLeave({ windows: [], under: [kind === "folder" ? `${key}/` : key] }, kind === "folder" ? "フォルダの名前を変えます。" : "タスク候補の名前を変えます。");
    if (!leave) return null;
    // 聞いている間に、ほかでその名前ができていることがある（このまま進むと、書きかけと、そのフォルダの開閉の覚えを消してから断られる）。入力を戻してから知らせる
    if (isTaken(projectId, from, to)) {
      await leave.release();
      return await reportTaken(kind, to);
    }
    try {
      // 変えたあとは開いているノートの見分け（パス）が変わり、捨てるものを引けなくなるので、先に捨てる（変えられなければ戻す）
      await leave.discard();
      // 頼む前に消す（応答のあとでは、先に届いた知らせで付け替えた、このフォルダの覚えまで消える）
      if (kind === "folder") forgetCandidateFolds(projectId, to);
      const { path, item } = await requestRename(projectId, kind, from, to);
      // 先に動かしてから、応答の行（記録も新しい）に置き換える（逆だと、行き先がもうあるので前のパスの行が残る）
      followCandidateMove({ projectId, from, to: path, toProjectId: projectId });
      if (item) putCandidateItem(projectId, item);
      return { path };
    } catch (e) {
      await leave.undo();
      throw e;
    } finally {
      await leave.release();
    }
  } catch (e) {
    // 一覧に出ていないファイル（.md でないもの・外で足したばかりのもの）と重なった
    if (e instanceof ApiError && e.status === 409) {
      await alert(TAKEN_TITLE, e.message);
      return "taken";
    }
    // 閉じるのを待つ（行へ戻すピントが、出ているお知らせに負けないように。続けて押したボタンの操作も、読み終えてから始まる）
    await reportFailure(RENAME_FAILED_TITLE)(e);
    return null;
  }
}

/** 名前を変えようとした行がもうないことを知らせ、一覧を取り直す */
export function reportMissing(projectId: number, kind: CandidateKind, path: string): void {
  reloadTaskBoard(projectId);
  void alert(RENAME_FAILED_TITLE, `「${candidateRowName(kind, path)}」が見つかりません。ほかで名前が変わったか、消されました。`);
}
