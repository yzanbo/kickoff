// 移すために作ったワークツリーを、移せなかったときに消す。会話を写す間は長く、その間に利用者やほかのチャットが使い始めることがあるので、
// 作ったときのままのときだけ消す（ブランチも -D で消すので、変更もコミットも戻せない）
import type { Project } from "@shared/projects/types";
import { workStateOf } from "@/foundation/core/workplace/workState";
import { removeWorktree } from "@/foundation/core/workplace/worktrees";
import type { ChatStoreDeps } from "@/features/chat/core/index";
import type { RunningTerminalsPort } from "./target";

export interface MadeWorktreeDeps {
  store: Pick<ChatStoreDeps, "chats">;
  /** 作業場所で動いている内蔵ターミナル（terminal が登録した関数。なければ見ない） */
  terminals: () => RunningTerminalsPort | null;
}

export interface MadeWorktree {
  /** いまの様子を「作ったときのまま」として覚える（作った直後と、持っていく変更を入れた直後に呼ぶ） */
  mark(): Promise<void>;
  /** 作ったときのままなら、ブランチごと消して null。手が入っていれば残し、利用者に伝える文を返す */
  discard(): Promise<string | null>;
}

export function madeWorktree({ store, terminals }: MadeWorktreeDeps, project: Pick<Project, "id" | "repo_path">, folder: string, branch: string): MadeWorktree {
  let made: string | null = null;
  const untouched = async () => {
    if (store.chats.inWorktree(project.id, folder).length > 0 || (terminals()?.in(folder, null) ?? []).length > 0) return false;
    return made !== null && (await workStateOf(folder)) === made;
  };
  return {
    mark: async () => void (made = await workStateOf(folder)),
    discard: async () => {
      if (!(await untouched())) return `移すために作ったワークツリー（${branch}）は、そのあとで使われているか、中身が変わっているので、消さずに残しました。要らなければ片付けてください`;
      await removeWorktree(project.repo_path, folder, { force: true, deleteBranch: true }).catch(() => {});
      return null;
    },
  };
}
