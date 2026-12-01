// AI に見せないノートを使えるか。フォルダ _ai-hidden が AI に渡す場所（プロジェクトの本体・決めたノートのフォルダ。共通の作業フォルダと
// 共通のノートのフォルダも。ゴミ箱のプロジェクトも戻せば渡すので数える）の中にあると、その場所を渡したチャットの AI がそのまま読める。
// 逆に中に持つと、その場所で動く AI の読みを守りが断ってしまう。どちらも「AI と関わらない場所」にならないので、重なれば使えない状態にする
import { NOTE_AREA_LABELS } from "@shared/notes/areas";
import type { AiHiddenNotesUnavailable } from "@shared/notes/types";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { ProjectStore } from "@/features/projects/core/index";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import type { NoteDirs } from "./noteDir";

const LABEL = NOTE_AREA_LABELS.ai_hidden;

/** 重なりを見る場所（本体と、決めたノートのフォルダ。まだ決めていないノートのフォルダは _ai-hidden と重ならない名前になる） */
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
