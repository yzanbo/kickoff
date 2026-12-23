// 移すために作ったワークツリーを、移せなかったときに消す。会話を写す間は長く、その間に利用者やほかのチャットが使い始めることがあるので、
// 作ったときのままのときだけ消す（ブランチも -D で消すので、変更もコミットも戻せない）
import type { Project } from "@shared/projects/types";
import { localRef } from "@shared/foundation/worktreeBase";
import { holderFinder } from "@/foundation/core/system/paths";
import { workStateOf } from "@/foundation/core/workplace/workState";
import { findWorktree, removeWorktree } from "@/foundation/core/workplace/worktrees";
import type { ChatStoreDeps, MoveBases } from "@/features/chat/core/index";
import type { RunningTerminalsPort } from "./target";

export interface MadeWorktreeDeps {
  store: Pick<ChatStoreDeps, "chats" | "projects">;
  /** 作業場所で動いている内蔵ターミナル（terminal が登録した関数。なければ見ない） */
  terminals: () => RunningTerminalsPort | null;
  /** 作ったブランチを、ほかのチャットが移る予約の元に選んでいるか */
  moveBases: Pick<MoveBases, "reservedBy">;
}

export interface MadeWorktree {
  /** いまの様子を「作ったときのまま」として覚える（作った直後と、持っていく変更を入れた直後に呼ぶ） */
  mark(): Promise<void>;
  /** 作ったときのままなら、ブランチごと消して null。手が入っていれば残し、利用者に伝える文を返す */
  discard(): Promise<string | null>;
}

export function madeWorktree({ store, terminals, moveBases }: MadeWorktreeDeps, project: Pick<Project, "id" | "repo_path">, folder: string, branch: string): MadeWorktree {
  let made: string | null = null;
  /** 中を作業場所や本体のフォルダにしているもの（同じリポジトリの別のフォルダを本体にしたプロジェクトも、同じワークツリーを使う） */
  const inUse = (root: string) => {
    const inside = holderFinder([root]);
    return [...store.chats.worktreePlaces().map((place) => place.path), ...store.projects.list().map((p) => p.repo_path)].some((dir) => inside(dir) !== null);
  };
  const untouched = async () => {
    const root = (await findWorktree(project.repo_path, folder))?.root ?? folder;
    if (made === null || (await workStateOf(folder)) !== made) return false;
    if (await moveBases.reservedBy(project.repo_path, [localRef(branch)])) return false;
    // 待ちを挟まない確かめは、消す直前に行う
    return !inUse(root) && (terminals()?.in(folder, null) ?? []).length === 0;
  };
  return {
    mark: async () => void (made = await workStateOf(folder)),
    discard: async () => {
      if (!(await untouched().catch(() => false))) return `移すために作ったワークツリー（${branch}）は、そのあとで使われているか、中身が変わっているので、消さずに残しました。要らなければ片付けてください`;
      return removeWorktree(project.repo_path, folder, { force: true, deleteBranch: true }).then(
        () => null,
        () => `移すために作ったワークツリー（${branch}）を消せなかったので、残っているかもしれません。要らなければ片付けてください`,
      );
    },
  };
}
