// 使用容量の画面から、ワークツリーを消せない理由（一覧に出し、消す直前にもう一度見る）
import { shellQuote } from "@shared/foundation/text/shellQuote";
import type { MoveBases } from "@/features/chat/core/index";
import { isSubagentWorktree, nestedIn } from "@/features/worktrees/core/placement";
import type { WorktreeRemover } from "@/features/worktrees/core/remove";
import { stillAdding } from "@/foundation/core/workplace/cutOff";
import type { WorktreePlace } from "./places";

export interface BlockDeps {
  remover: Pick<WorktreeRemover, "users" | "removing">;
  moveBases: Pick<MoveBases, "movingTo">;
  /** Kickoff がいま作っている途中か（取り出し終えて、node_modules を写している間も） */
  making(root: string): boolean;
}

export interface Block {
  reason: string;
  /** 利用者が自分で直すためのコマンド */
  command: string | null;
}

const block = (reason: string, command: string | null = null): Block => ({ reason, command });

const unlockCommand = ({ worktree, list }: WorktreePlace): string => `git -C ${shellQuote(list.find((w) => w.main)?.root ?? worktree.root)} worktree unlock ${shellQuote(worktree.root)}`;

/** 消せない理由（消せるなら null） */
export async function blockOf(deps: BlockDeps, place: WorktreePlace, all: readonly WorktreePlace[]): Promise<Block | null> {
  const own = await ownBlockOf(deps, place);
  if (own) return own;
  // 中のものは一緒に選べば内側から消せるので、中に消せないものがあるときだけ断る
  for (const inner of nestedIn(place.worktree.root, place.list)) {
    const found = all.find((p) => p.worktree.root === inner.root);
    if (!found || (await ownBlockOf(deps, found))) return block(`中にある別の作業場所（${inner.branch ?? inner.root}）を消せないので、消せません`);
  }
  return null;
}

async function ownBlockOf({ remover, moveBases, making }: BlockDeps, place: WorktreePlace): Promise<Block | null> {
  const { worktree, list, trashed, missingVolume, trashedHome, unreadable, cut } = place;
  const { root } = worktree;
  if (missingVolume !== null) return block(`ディスク「${missingVolume}」が見えません`);
  if (trashed) return block("ゴミ箱のプロジェクトのものです。消すときは、先にプロジェクトを戻してください");
  if (trashedHome !== null) return block(`ゴミ箱のプロジェクト「${trashedHome}」のフォルダにしています。先に、プロジェクトを戻すか、ゴミ箱から完全に消してください`);
  const project = remover.users.projectIn(worktree);
  if (project) return block(`プロジェクト「${project.name}」のフォルダにしています`);
  if (unreadable !== null) return block(unreadable);
  if (remover.removing(worktree.path)) return block("消している途中です");
  const moving = moveBases.movingTo(root);
  if (making(root) || (cut === "adding" && (await stillAdding(place.projects[0].repo_path, root)))) return block("作っている途中です");
  if (cut === "adding") {
    return moving === null
      ? block("作りかけで残っています。ロックを外すと消せます", unlockCommand(place))
      : block(`作りかけで残っています。チャット「${moving}」で、もう一度試すか予約をやめてください`);
  }
  if (worktree.locked) return block("ロックされています。外すと消せます", unlockCommand(place));
  if (moving !== null) return block(`チャット「${moving}」がここへ移る予約をしています。先に予約をやめてください`);
  if (remover.users.busyAmong(remover.users.chatsIn(worktree, list))) return block("ここで作業中のチャットがあります");
  const busy = isSubagentWorktree(root) ? remover.users.busyInRepo(list) : null;
  return busy === null ? null : block(`同じリポジトリのチャット「${busy}」が作業中です（サブエージェントが使っているかもしれません）`);
}
