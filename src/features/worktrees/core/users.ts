// ワークツリーを使っているもの（作業場所にしているチャット・本体のフォルダにしているプロジェクト）。消してよいか・消したあとに本体へ戻すものを決める
import type { Chat } from "@shared/chat/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import type { ChatRunPort, ChatStoreDeps } from "@/features/chat/core/index";
import { holderFinder } from "@/foundation/core/system/paths";

/** チャットの作業場所（プロジェクトと、そのプロジェクトのチャットの worktree_path） */
export interface ChatPlace {
  projectId: number;
  path: string;
}

export class WorktreeUsers {
  constructor(private readonly deps: { store: Pick<ChatStoreDeps, "projects" | "chats">; runner: Pick<ChatRunPort, "isBusy" | "busyChats" | "live"> }) {}

  /**
   * そのワークツリーの中にある、チャットの作業場所。同じリポジトリの中の別のフォルダを本体にしているプロジェクトも、同じワークツリーの中で作業していることがある
   * （ブランチが同じなら使い回す）ので、本体のフォルダがどれかの作業場所の中にあるプロジェクトをすべて見る。
   * ただし、このワークツリーの中を本体にしているプロジェクトのものは除く: ふつうは消すのを断る（projectIn）ので見なくてよく、断らないのは別のものに替わったときだけで、
   * そのプロジェクトのチャット（替わったあとのフォルダの中に作ったワークツリーなど）は、外す記録とは関係がない。
   * プロジェクトのフォルダからパスを組み立てて比べない: git は登録と違う綴り（大文字・小文字、濁点の持ち方）を返すので、作業場所と文字が合わない
   */
  placesIn(worktree: GitWorktree, list: GitWorktree[]): ChatPlace[] {
    const holderOf = holderFinder(list.map((w) => w.root));
    const { chats, projects } = this.deps.store;
    return chats.worktreePlaces().filter((place) => {
      const project = holderOf(place.path) === worktree.root ? projects.get(place.projectId) : undefined;
      const home = project ? holderOf(project.repo_path) : null;
      return home !== null && home !== worktree.root;
    });
  }

  /** そのワークツリーの中を本体のフォルダにしているプロジェクト（git の本体でなくても、消すとプロジェクトごと使えなくなる） */
  projectIn(worktree: GitWorktree): Project | undefined {
    const holderOf = holderFinder([worktree.root]);
    return this.deps.store.projects.list().find((p) => holderOf(p.repo_path) !== null);
  }

  /** その作業場所を使っているチャット（アーカイブしたものも） */
  chatsAt(places: readonly ChatPlace[]): Chat[] {
    return places.flatMap((place) => this.deps.store.chats.inWorktree(place.projectId, place.path));
  }

  /** そのワークツリーを使っているチャット */
  chatsIn(worktree: GitWorktree, list: GitWorktree[]): Chat[] {
    return this.chatsAt(this.placesIn(worktree, list));
  }

  /** 同じリポジトリのどこかで作業中のチャットの名前（except は数えない）。サブエージェントのワークツリーは、どのチャットが使っているか分からないので、これで見る */
  busyInRepo(list: readonly GitWorktree[], except: number | null = null): string | null {
    const holderOf = holderFinder(list.map((w) => w.root));
    const { chats, projects } = this.deps.store;
    const inRepo = (chatId: number) => {
      const project = projects.get(chats.get(chatId)?.project_id ?? 0);
      return project !== undefined && holderOf(project.repo_path) !== null;
    };
    return this.deps.runner.busyChats().find((c) => c.id !== except && inRepo(c.id))?.title ?? null;
  }

  /** 作業中のチャットがあるか（settling: 作業の終わりにすること（この片付けを待つ予約した移動）の間は数えないチャット） */
  busyAmong(chats: readonly Chat[], settling: number | null = null): boolean {
    const { runner } = this.deps;
    return chats.some((c) => runner.isBusy(c.id) && !(c.id === settling && runner.live(c.id).phase === "settling"));
  }
}
