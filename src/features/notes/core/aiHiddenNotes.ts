// AI に見せないノートの守りの材料: 使えるか（aiHiddenUnavailable）・AI に読ませない場所（aiHiddenDirs）・パスがその中か（insideAiHidden）・
// プロジェクトを本当に消すときに一緒に消す（purgeAiHiddenOf）。
// 使えるか: フォルダ _ai-hidden が AI に渡す場所（プロジェクトの本体・決めたノートのフォルダ。共通の作業フォルダと
// 共通のノートのフォルダも。ゴミ箱のプロジェクトも戻せば渡すので数える）の中にあると、その場所を渡したチャットの AI がそのまま読める。
// 逆に中に持つと、その場所で動く AI の読みを守りが断ってしまう。どちらも「AI と関わらない場所」にならないので、重なれば使えない状態にする
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { NOTE_AREA_LABELS, type ProjectTrashAiHidden } from "@shared/notes/areas";
import type { AiHiddenNotesUnavailable } from "@shared/notes/types";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { ProjectStore } from "@/features/projects/core/index";
import { isInside, realPathLoose, realPathOrSelf } from "@/foundation/core/system/paths";
import type { NoteDirs } from "./noteDir";

const LABEL = NOTE_AREA_LABELS.ai_hidden;

/** 添付・ノートの写しを断る文（ファイルを選ぶ添付と、入力欄にノートを足す写しで同じ） */
export const AI_HIDDEN_ATTACH_DENIED = `${LABEL}は、チャットに添付できません（AI に中身を読ませないため。AI に見せたいときは、ふつうのノートへ移してください）`;

/**
 * AI に見せないノートのゴミ箱の置き場（_ai-hidden の中。Kickoff のゴミ箱の置き場 trash/ は AI の kickoff-trash が書ける＝読めるので使わない。
 * _ai-hidden の中なら AI に読ませない場所にそのまま入る。「.」で始めるのはプロジェクトのフォルダ名と重ならないため）
 */
export const AI_HIDDEN_TRASH_FOLDER = ".trash";

/** 重なりを見る場所（本体と、決めたノートのフォルダ。まだ決めていないノートのフォルダはノートの親フォルダの下なので数えない） */
function placesOf(dirs: Pick<NoteDirs, "dirOf">, p: Project): { dir: string; what: string }[] {
  const common = isCommonProject(p);
  const notes = p.note_dir || p.note_folder ? [{ dir: dirs.dirOf(p), what: common ? "共通のノートのフォルダ" : "ノートのフォルダ" }] : [];
  return [{ dir: p.repo_path, what: common ? "共通のチャットの作業フォルダ" : "フォルダ" }, ...notes];
}

/** 使えない理由（使えるなら null）。重なった相手の場所も実体のパスで比べる（リンクで別の名前を付けたフォルダも同じ場所） */
export function aiHiddenUnavailable(d: { projects: Pick<ProjectStore, "list" | "trashed">; dirs: Pick<NoteDirs, "dirOf" | "hiddenRoot"> }): AiHiddenNotesUnavailable | null {
  const root = realPathLoose(d.dirs.hiddenRoot());
  const trashed = d.projects.trashed();
  for (const p of [...d.projects.list(), ...trashed]) {
    for (const { dir, what } of placesOf(d.dirs, p)) {
      const real = realPathLoose(dir);
      if (!isInside(real, root) && !isInside(root, real)) continue;
      const owner = isCommonProject(p) ? "" : `プロジェクト「${p.name}」${trashed.includes(p) ? "（Kickoff のゴミ箱にあります）" : ""}の`;
      return {
        message: `${LABEL}のフォルダ（${root}）が、${owner}${what}（${real}）と重なるので、${LABEL}を使えません。設定の「ノートの保存先」か、重なったフォルダの場所を変えてください`,
        project_id: p.id,
      };
    }
  }
  return null;
}

/**
 * AI に読ませない場所（チャットの実行の hiddenDirs）: _ai-hidden（まだなくても名前で入れる。実行の途中で作られても守るため）と、その実体、
 * 中のフォルダのうちリンクで外を指すものの実体（実体のパスで読まれても断るため）。使えない状態でも入れる（重なった場所に置かれたノートも守る）
 */
export function aiHiddenDirs(root: string): string[] {
  let linked: string[] = [];
  try {
    linked = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isSymbolicLink()).map((e) => realPathOrSelf(path.join(root, e.name)));
  } catch {
    // まだない・読めない（名前と実体だけで守る）
  }
  return [...new Set([root, realPathLoose(root), ...linked])];
}

/** パスが AI に読ませない場所の中か（字面とリンクを解いた実体の両方で比べる。AI のツールが渡されたパスを解く前に確かめる） */
export function insideAiHidden(hiddenDirs: readonly string[], target: string): boolean {
  const targets = [path.resolve(target), realPathLoose(target)];
  return hiddenDirs.some((dir) => targets.some((t) => isInside(dir, t)));
}

const PURGE_WITH_PROJECT: ProjectTrashAiHidden = "delete";

/**
 * プロジェクトを本当に消すとき（ゴミ箱の 3 日後・「今すぐ消す」）、ゴミ箱に入れる確かめで「一緒に消す」を選んでいれば、そのプロジェクトの
 * AI に見せないノートのフォルダを消す（残す・選んでいない = 聞かなかったときは残す）。フォルダ名を決めていない（作ったことがない）なら何もしない
 * （決めるならこうなる名前は、ほかのプロジェクトのものと重なりうるため）。ほかのプロジェクト（ゴミ箱のものも）が同じフォルダを使っていても消さない
 * （ノートのフォルダを別の場所にしたプロジェクトの note_folder は、前の版では使用中に数えず、同じ名前が 2 つのプロジェクトに付きうるため）。
 * リンクならリンクだけを消す（rm は辿らない）
 */
export async function purgeAiHiddenOf(
  d: { dirs: Pick<NoteDirs, "hiddenDirOf" | "hiddenRoot">; projects: Pick<ProjectStore, "list" | "trashed"> },
  project: Project,
  choice: string | undefined,
): Promise<void> {
  if (choice !== PURGE_WITH_PROJECT || isCommonProject(project) || !project.note_folder) return;
  const dir = d.dirs.hiddenDirOf(project);
  // _ai-hidden の直下のフォルダだけ（根やゴミ箱の置き場を消さない）
  if (path.dirname(dir) !== d.dirs.hiddenRoot() || path.basename(dir) === AI_HIDDEN_TRASH_FOLDER) return;
  const shared = [...d.projects.list(), ...d.projects.trashed()].some((p) => p.id !== project.id && p.note_folder && d.dirs.hiddenDirOf(p) === dir);
  if (shared) return;
  await fsp.rm(dir, { recursive: true, force: true });
}
